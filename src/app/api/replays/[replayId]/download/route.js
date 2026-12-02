import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { createR2SignedDownloadUrl, extractR2Key, isR2Configured } from '@/lib/r2Storage';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/replays/[replayId]/download
 * Redireciona (302) direto para o CDN (R2 ou Supabase) com Content-Disposition: attachment
 * para iniciar o download automático sem CORS, sem abrir aba extra e sem trafegar vídeo pela Vercel.
 */
export async function GET(_request, context) {
  const { replayId } = await context.params;
  if (!replayId || !UUID_REGEX.test(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    let { data: replay, error } = await supabaseAdmin
      .from('replays')
      .select('id, status, video_url, quadras(arenas(nome))')
      .eq('id', replayId)
      .maybeSingle();

    if (error && (error.code === '42703' || String(error.message || '').includes('status'))) {
      const fallback = await supabaseAdmin
        .from('replays')
        .select('id, video_url, quadras(arenas(nome))')
        .eq('id', replayId)
        .maybeSingle();
      replay = fallback.data;
      error = fallback.error;
    }

    if (error || !replay?.video_url) {
      return NextResponse.json({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    if (['captured', 'processing', 'validating', 'uploading'].includes(replay.status)) {
      return NextResponse.json(
        { error: 'O vídeo ainda está sendo finalizado com as logos. Aguarde alguns segundos.' },
        { status: 409 }
      );
    }

    const arenaNome = replay.quadras?.arenas?.nome || 'arena';
    const arenaSlug = arenaNome.toLowerCase().replace(/[^a-z0-9]/g, '-');
    const filename = `fox-replay-${arenaSlug}-${replay.id.slice(0, 8)}.mp4`;

    const r2Key = isR2Configured() ? extractR2Key(replay.video_url) : null;
    if (r2Key) {
      const signedUrl = await createR2SignedDownloadUrl(r2Key, filename);
      return NextResponse.redirect(signedUrl, 302);
    }

    const url = new URL(replay.video_url);
    if (url.pathname.includes('/storage/v1/object/')) {
      url.searchParams.set('download', filename);
    }

    return NextResponse.redirect(url.toString(), 302);
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]/download:', err);
    return NextResponse.json({ error: 'Falha ao iniciar download.' }, { status: 500 });
  }
}
