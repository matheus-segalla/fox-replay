import { extrairCaminhoBucketReplays } from './adminRouteAuth';
import { deleteR2Objects, extractR2Key, isR2Configured } from './r2Storage';

/**
 * Remove arquivos de mídia (.mp4, .jpg, overlays) do Supabase Storage e/ou Cloudflare R2
 * de forma deduplicada e em lotes.
 */
export async function removerArquivosReplays({ supabaseAdmin, urls = [], keys = [] }) {
  const caminhosSupabase = new Set();
  const caminhosR2 = new Set();

  for (const key of keys) {
    if (typeof key === 'string' && key.trim()) {
      caminhosR2.add(key.trim());
    }
  }

  for (const url of urls) {
    if (typeof url !== 'string' || !url.trim()) continue;
    const pathSupa = extrairCaminhoBucketReplays(url);
    if (pathSupa) caminhosSupabase.add(pathSupa);

    const pathR2 = extractR2Key(url);
    if (pathR2) caminhosR2.add(pathR2);
  }

  let arquivosRemovidos = 0;
  const listaSupabase = Array.from(caminhosSupabase);

  for (let i = 0; i < listaSupabase.length; i += 100) {
    const lote = listaSupabase.slice(i, i + 100);
    const { error } = await supabaseAdmin.storage.from('replays').remove(lote);
    if (!error) {
      arquivosRemovidos += lote.length;
    } else {
      console.error('Erro ao remover lote do Supabase Storage:', error);
    }
  }

  if (isR2Configured() && caminhosR2.size > 0) {
    try {
      arquivosRemovidos += await deleteR2Objects(Array.from(caminhosR2));
    } catch (errR2) {
      console.error('Erro ao remover lote do Cloudflare R2:', errR2);
    }
  }

  return arquivosRemovidos;
}
