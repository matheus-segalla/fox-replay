import { NextResponse, after } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { extrairCaminhoBucketReplays } from '@/lib/adminRouteAuth';
import { createR2SignedDownloadUrl, extractR2Key, isR2Configured } from '@/lib/r2Storage';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';

/**
 * GET /api/replays/[replayId]/download?exportId=...
 * Verifica se a exportação personalizada está pronta (`status === 'ready'`)
 * e redireciona (302) para URL assinada temporária do R2 com Content-Disposition: attachment.
 * Mantém compatibilidade com replays legados pré-V6 que não possuem `raw_key`.
 */
export async function GET(request, context) {
  const rl = await verificarRateLimit(request, {
    chave: 'replay_download_get',
    limite: 30,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas solicitações de download. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const exportId = searchParams.get('exportId');
    const supabaseAdmin = getSupabaseAdmin();

    const { data: replay, error } = await supabaseAdmin
      .from('replays')
      .select('id, video_url, raw_key, branding_version_id, quadras(arenas(nome))')
      .eq('id', replayId)
      .maybeSingle();

    if (error || !replay) {
      return NextResponse.json({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    const arenaNome = replay.quadras?.arenas?.nome || 'arena';
    const arenaSlug = arenaNome.toLowerCase().replace(/[^a-z0-9]/g, '-');
    const filename = `fox-replay-${arenaSlug}-${replay.id.slice(0, 8)}.mp4`;

    // 1. Procura exportação personalizada pronta em `replay_exports`
    let qExp = supabaseAdmin
      .from('replay_exports')
      .select('id, status, output_key')
      .eq('replay_id', replay.id);

    if (isValidUuid(exportId)) {
      qExp = qExp.eq('id', exportId);
    } else if (replay.branding_version_id) {
      qExp = qExp.eq('branding_version_id', replay.branding_version_id).eq('export_profile', 'reels_1080x1920');
    } else {
      qExp = qExp.order('created_at', { ascending: false }).limit(1);
    }

    const { data: exportRow } = await qExp.maybeSingle();

    const registrarDownloadServidor = async () => {
      try {
        const { error: errDown } = await supabaseAdmin.rpc('incrementar_download', {
          replay_id: replay.id,
        });
        if (errDown) console.error('Erro ao incrementar download:', errDown);
      } catch {}
    };

    if (exportRow) {
      if (exportRow.status !== 'ready' || !exportRow.output_key) {
        return NextResponse.json(
          { error: 'Exportação personalizada ainda está sendo processada.' },
          { status: 409 }
        );
      }

      if (isR2Configured()) {
        const signedUrl = await createR2SignedDownloadUrl(exportRow.output_key, filename);
        after(() => registrarDownloadServidor());
        return NextResponse.redirect(signedUrl, 302);
      }
    }

    // Se o replay usa `raw_key` (modelo on-demand), não entrega o bruto sem exportação pronta
    if (replay.raw_key) {
      return NextResponse.json(
        { error: 'Solicite a exportação personalizada antes de baixar.' },
        { status: 409 }
      );
    }

    // Fallback para replays legados pré-V6 (já finalizados no bucket antigo)
    if (!replay.video_url) {
      return NextResponse.json({ error: 'Arquivo de vídeo indisponível.' }, { status: 404 });
    }

    const r2Key = isR2Configured() ? extractR2Key(replay.video_url) : null;
    if (r2Key) {
      const signedUrl = await createR2SignedDownloadUrl(r2Key, filename);
      after(() => registrarDownloadServidor());
      return NextResponse.redirect(signedUrl, 302);
    }

    const sbPath = extrairCaminhoBucketReplays(replay.video_url);
    if (sbPath) {
      const { data: signedSb, error: errSignedSb } = await supabaseAdmin.storage
        .from('replays')
        .createSignedUrl(sbPath, 300, { download: filename });
      if (!errSignedSb && signedSb?.signedUrl) {
        after(() => registrarDownloadServidor());
        return NextResponse.redirect(signedSb.signedUrl, 302);
      }
    }

    const url = new URL(replay.video_url);
    if (url.pathname.includes('/storage/v1/object/')) {
      url.searchParams.set('download', filename);
    }

    after(() => registrarDownloadServidor());
    return NextResponse.redirect(url.toString(), 302);
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]/download:', err);
    return NextResponse.json({ error: 'Falha ao iniciar download.' }, { status: 500 });
  }
}
