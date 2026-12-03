import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarUsuarioApi, extrairCaminhoBucketReplays } from '@/lib/adminRouteAuth';
import { isSuperAdmin } from '@/lib/auth';
import { deleteR2Objects, extractR2Key, isR2Configured } from '@/lib/r2Storage';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const { replayId } = await context.params;
  if (!replayId || !UUID_REGEX.test(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { replay, error } = await buscarReplayComDono(supabaseAdmin, replayId);

    if (error || !replay) {
      return NextResponse.json({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    const ehDono = replay.quadras?.arenas?.usuario_id === user.id;
    if (!isSuperAdmin(user) && !ehDono) {
      return NextResponse.json({ error: 'Sem permissão para acessar este replay.' }, { status: 403 });
    }

    return NextResponse.json({ replay });
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]:', err);
    return NextResponse.json({ error: 'Erro interno ao consultar replay.' }, { status: 500 });
  }
}

/**
 * DELETE /api/replays/[replayId]
 * Exclui o replay do banco de dados E apaga os arquivos .mp4 e .jpg no Supabase Storage.
 * Permitido para o Dono da Arena correspondente ou para o Super Admin (LGPD / Moderação).
 */
export async function DELETE(request, context) {
  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return errorResponse;

  const { replayId } = await context.params;
  if (!replayId || !UUID_REGEX.test(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { replay, error } = await buscarReplayComDono(supabaseAdmin, replayId);

    if (error || !replay) {
      return NextResponse.json({ error: 'Replay não encontrado ou já excluído.' }, { status: 404 });
    }

    const ehDono = replay.quadras?.arenas?.usuario_id === user.id;
    if (!isSuperAdmin(user) && !ehDono) {
      return NextResponse.json(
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
      return NextResponse.json({ error: errDelete.message }, { status: 500 });
    }

    const urls = [replay.video_url, replay.raw_video_url, replay.thumbnail_url].filter(Boolean);
    const caminhosSupabase = Array.from(
      new Set(urls.map((u) => extrairCaminhoBucketReplays(u)).filter(Boolean))
    );
    const caminhosR2 = Array.from(
      new Set([
        ...(replay.raw_key ? [replay.raw_key] : []),
        ...exportKeys,
        ...urls.map((u) => extractR2Key(u)).filter(Boolean),
      ])
    );

    let arquivosRemovidos = 0;
    if (caminhosSupabase.length > 0) {
      const { error: errStorage } = await supabaseAdmin.storage
        .from('replays')
        .remove(caminhosSupabase);
      if (!errStorage) {
        arquivosRemovidos += caminhosSupabase.length;
      } else {
        console.warn('Replay excluído do banco, mas falha parcial no Storage:', errStorage);
      }
    }

    if (isR2Configured() && caminhosR2.length > 0) {
      try {
        arquivosRemovidos += await deleteR2Objects(caminhosR2);
      } catch (errR2) {
        console.warn('Replay excluído do banco, mas falha parcial no R2:', errR2);
      }
    }

    return NextResponse.json({ ok: true, id: replayId, arquivosRemovidos });
  } catch (err) {
    console.error('Erro em DELETE /api/replays/[replayId]:', err);
    return NextResponse.json({ error: 'Erro interno ao excluir replay.' }, { status: 500 });
  }
}
