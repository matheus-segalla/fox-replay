import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  autenticarUsuarioApi,
  extrairCaminhoBucketReplays,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isSuperAdmin } from '@/lib/auth';
import { isValidUuid } from '@/lib/validators';
import { removerArquivosReplays } from '@/lib/mediaCleanup';
import { createR2SignedGetUrl, extractR2Key, isR2Configured } from '@/lib/r2Storage';
import { cacheDel } from '@/lib/redisCache';

async function resolverPlaybackUrlAssinada(supabaseAdmin, replay) {
  const candidata = replay.video_url || replay.raw_video_url || '';

  if (replay.raw_key && isR2Configured()) {
    return createR2SignedGetUrl(replay.raw_key, 1800);
  }

  const r2Key = isR2Configured() ? extractR2Key(candidata) : null;
  if (r2Key) {
    return createR2SignedGetUrl(r2Key, 1800);
  }

  const sbPath = extrairCaminhoBucketReplays(candidata);
  if (sbPath) {
    const { data, error } = await supabaseAdmin.storage
      .from('replays')
      .createSignedUrl(sbPath, 1800);
    if (!error && data?.signedUrl) {
      return data.signedUrl;
    }
  }

  return null;
}

async function buscarReplayComDono(supabaseAdmin, replayId) {
  let { data, error } = await supabaseAdmin
    .from('replays')
    .select(
      'id, video_url, raw_video_url, raw_key, thumbnail_url, visualizacoes, downloads, criado_em, quadra_id, quadras(id, nome, arena_id, arenas(id, nome, cidade, usuario_id))'
    )
    .eq('id', replayId)
    .maybeSingle();

  if (error && (error.code === '42703' || String(error.message || '').includes('raw_key') || String(error.message || '').includes('raw_video_url') || String(error.message || '').includes('thumbnail_url'))) {
    const fallback = await supabaseAdmin
      .from('replays')
      .select(
        'id, video_url, visualizacoes, downloads, criado_em, quadra_id, quadras(id, nome, arena_id, arenas(id, nome, cidade, usuario_id))'
      )
      .eq('id', replayId)
      .maybeSingle();
    data = fallback.data;
    error = fallback.error;
  }

  return { replay: data, error };
}

/**
 * GET /api/replays/[replayId]
 * Consulta detalhes completos de um replay para moderação / LGPD (Dono da Arena ou Super Admin).
 */
export async function GET(request, context) {
  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'replay_detail_get',
    identificador: user.id,
    limite: 40,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return jsonAdminNoStore({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { replay, error } = await buscarReplayComDono(supabaseAdmin, replayId);

    if (error || !replay) {
      return jsonAdminNoStore({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    const ehDono = replay.quadras?.arenas?.usuario_id === user.id;
    if (!isSuperAdmin(user) && !ehDono) {
      return jsonAdminNoStore({ error: 'Sem permissão para acessar este replay.' }, { status: 403 });
    }

    const playbackUrl = await resolverPlaybackUrlAssinada(supabaseAdmin, replay).catch(() => null);

    return jsonAdminNoStore({
      replay: {
        id: replay.id,
        thumbnail_url: replay.thumbnail_url || null,
        visualizacoes: replay.visualizacoes || 0,
        downloads: replay.downloads || 0,
        criado_em: replay.criado_em,
        quadra_id: replay.quadra_id,
        quadras: replay.quadras,
        playbackUrl,
      },
    });
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao consultar replay.' }, { status: 500 });
  }
}

/**
 * DELETE /api/replays/[replayId]
 * Exclui o replay do banco de dados E apaga os arquivos .mp4 e .jpg no Supabase Storage.
 * Permitido para o Dono da Arena correspondente ou para o Super Admin (LGPD / Moderação).
 */
export async function DELETE(request, context) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'replay_delete',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return jsonAdminNoStore({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { replay, error } = await buscarReplayComDono(supabaseAdmin, replayId);

    if (error || !replay) {
      return jsonAdminNoStore({ error: 'Replay não encontrado ou já excluído.' }, { status: 404 });
    }

    const ehDono = replay.quadras?.arenas?.usuario_id === user.id;
    if (!isSuperAdmin(user) && !ehDono) {
      return jsonAdminNoStore(
        { error: 'Você não tem permissão para excluir este replay.' },
        { status: 403 }
      );
    }

    // Busca chaves de exportações antes do DELETE CASCADE
    let exportKeys = [];
    try {
      const { data: exps } = await supabaseAdmin
        .from('replay_exports')
        .select('output_key')
        .eq('replay_id', replayId);
      exportKeys = (exps || []).map((e) => e.output_key).filter(Boolean);
    } catch {}

    const { error: errDelete } = await supabaseAdmin
      .from('replays')
      .delete()
      .eq('id', replayId);

    if (errDelete) {
      console.error('Erro Supabase ao excluir replay:', errDelete);
      return jsonAdminNoStore({ error: 'Falha ao excluir replay do banco.' }, { status: 500 });
    }

    const arquivosRemovidos = await removerArquivosReplays({
      supabaseAdmin,
      urls: [replay.video_url, replay.raw_video_url, replay.thumbnail_url],
      keys: [replay.raw_key, ...exportKeys],
    });

    await Promise.all([
      cacheDel('cache:noc:replays_count:v1'),
      isSuperAdmin(user)
        ? registrarAuditoriaAdmin(supabaseAdmin, {
            actor: user,
            action: 'lgpd.delete_replay',
            targetType: 'replay',
            targetId: replayId,
            metadata: {
              arena: replay.quadras?.arenas?.nome || null,
              quadra: replay.quadras?.nome || null,
              arquivos_removidos: arquivosRemovidos,
            },
          })
        : Promise.resolve(),
    ]);

    return jsonAdminNoStore({ ok: true, id: replayId, arquivosRemovidos });
  } catch (err) {
    console.error('Erro em DELETE /api/replays/[replayId]:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao excluir replay.' }, { status: 500 });
  }
}
