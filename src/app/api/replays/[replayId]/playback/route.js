import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { extrairCaminhoBucketReplays } from '@/lib/adminRouteAuth';
import { createR2SignedGetUrl, extractR2Key, isR2Configured } from '@/lib/r2Storage';
import { verificarRateLimit } from '@/lib/rateLimit';
import { OVERLAY_LAYOUT_VERSION } from '@/lib/brandingService';
import { getPlatformBranding } from '@/lib/platformBranding';
import { normalizeSponsors, sponsorsSignature } from '@/lib/videoOverlayLayout';
import { isValidUuid } from '@/lib/validators';

/**
 * GET /api/replays/[replayId]/playback
 * Retorna a URL assinada do vídeo original no R2 + metadados da versão de branding
 * associada ao replay para renderização instantânea no player HTML/CSS.
 */
export async function GET(request, context) {
  const rl = await verificarRateLimit(request, {
    chave: 'replay_playback_get',
    limite: 60,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas solicitações. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    let { data: replay, error } = await supabaseAdmin
      .from('replays')
      .select(`
        id,
        video_url,
        raw_video_url,
        raw_key,
        thumbnail_url,
        status,
        branding_version_id,
        branding_snapshot,
        criado_em,
        quadra_id,
        quadras (
          id,
          nome,
          arenas (
            id,
            nome,
            cidade,
            logo_url,
            logo_video_url,
            patrocinadores
          )
        )
      `)
      .eq('id', replayId)
      .maybeSingle();

    if (error && error.code === '42703') {
      const fallback = await supabaseAdmin
        .from('replays')
        .select(`
          id,
          video_url,
          thumbnail_url,
          criado_em,
          quadra_id,
          quadras (
            id,
            nome,
            arenas (
              id,
              nome,
              cidade,
              logo_url,
              patrocinadores
            )
          )
        `)
        .eq('id', replayId)
        .maybeSingle();
      replay = fallback.data;
      error = fallback.error;
    }

    if (error || !replay) {
      return NextResponse.json({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    // Incremento de visualização no servidor (rota já protegida por rate limit — AUD-23)
    const { searchParams } = new URL(request.url);
    if (searchParams.get('countView') !== '0') {
      supabaseAdmin
        .rpc('incrementar_visualizacao', { replay_id: replay.id })
        .then(({ error: errView }) => {
          if (errView) console.error('Erro ao incrementar visualização:', errView);
        })
        .catch(() => {});
    }

    // Resolve URL assinada do vídeo no R2:
    // - Novo modelo (raw_key preenchido): usa raw_key (original sem alteração)
    // - Legado pré-V6 (raw_key nulo): se video_url já aponta para /final/, usa video_url (pois o raw/ antigo foi apagado pelo worker antigo)
    let r2Key = null;
    let hasRawKey = false;
    let playbackUrl = replay.video_url || replay.raw_video_url;

    if (replay.raw_key) {
      r2Key = replay.raw_key;
      hasRawKey = true;
    } else if (replay.video_url && replay.video_url.includes('/final/')) {
      r2Key = isR2Configured() ? extractR2Key(replay.video_url) : null;
      hasRawKey = false;
    } else {
      const candidateUrl = replay.video_url || replay.raw_video_url;
      r2Key = isR2Configured() ? extractR2Key(candidateUrl) : null;
      hasRawKey = Boolean(r2Key && candidateUrl?.includes('/raw/'));
    }

    const exportProfile = 'reels_1080x1920';
    let qExp = supabaseAdmin
      .from('replay_exports')
      .select('id, status, output_key, error_message, updated_at')
      .eq('replay_id', replay.id)
      .eq('export_profile', exportProfile);

    if (replay.branding_version_id) {
      qExp = qExp.eq('branding_version_id', replay.branding_version_id);
    } else {
      qExp = qExp.is('branding_version_id', null);
    }

    const sbPath = !r2Key ? extrairCaminhoBucketReplays(playbackUrl) : null;

    const [signedPlaybackUrl, bvRes, expRes, platformBranding] = await Promise.all([
      r2Key && isR2Configured()
        ? createR2SignedGetUrl(r2Key, 1800)
        : sbPath
        ? supabaseAdmin.storage
            .from('replays')
            .createSignedUrl(sbPath, 1800)
            .then(({ data }) => data?.signedUrl || playbackUrl)
        : Promise.resolve(playbackUrl),
      replay.branding_version_id
        ? supabaseAdmin
            .from('arena_branding_versions')
            .select('id, version, config, overlay_key, created_at')
            .eq('id', replay.branding_version_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      qExp.maybeSingle(),
      getPlatformBranding(supabaseAdmin),
    ]);

    playbackUrl = signedPlaybackUrl;
    const arenaObj = replay.quadras?.arenas || null;
    const snap = replay.branding_snapshot || null;
    const activeArenaVideoLogoUrl = arenaObj?.logo_video_url || arenaObj?.logo_url || null;

    const brandingVersion = bvRes?.data || null;
    const bvFoxUrl = brandingVersion?.config?.fox_logo?.url || null;
    const bvFoxVersion = brandingVersion?.config?.fox_logo?.asset_version || null;
    const bvLayoutVersion = brandingVersion?.config?.overlay_layout_version || null;
    const bvArenaUrl = brandingVersion?.config?.arena_logo?.url || null;
    const activeCustomFoxUrl = platformBranding?.customVideoLogoUrl || null;
    const activeSponsorsSig = arenaObj ? sponsorsSignature(arenaObj.patrocinadores) : null;
    const bvSponsorsSig = sponsorsSignature(brandingVersion?.config?.sponsors);
    const brandingMatchesActiveLogos =
      !brandingVersion ||
      (bvFoxUrl === activeCustomFoxUrl &&
        bvFoxVersion === platformBranding.assetVersion &&
        bvLayoutVersion === OVERLAY_LAYOUT_VERSION &&
        (!arenaObj ||
          (bvArenaUrl === activeArenaVideoLogoUrl && bvSponsorsSig === activeSponsorsSig)));
    const exportRow =
      brandingMatchesActiveLogos && !expRes?.error && expRes?.data
        ? expRes.data
        : null;

    const logoOficialArena = arenaObj?.logo_url || arenaObj?.logo_video_url || null;
    const logoVideoArena =
      activeArenaVideoLogoUrl ||
      brandingVersion?.config?.arena_logo?.url ||
      snap?.arena_logo_url ||
      null;

    return NextResponse.json({
      id: replay.id,
      playbackUrl,
      thumbnailUrl: replay.thumbnail_url || null,
      status: replay.status || 'ready',
      hasRawKey,
      criadoEm: replay.criado_em,
      quadraId: replay.quadras?.id || replay.quadra_id,
      nomeQuadra: replay.quadras?.nome || 'Quadra Monitorada',
      arenaId: arenaObj?.id || null,
      nomeArena: brandingVersion?.config?.arena_logo?.name || snap?.arena_nome || arenaObj?.nome || 'Arena Parceira',
      cidadeArena: arenaObj?.cidade || '',
      logoArena: logoOficialArena,
      logoVideoArena,
      foxLogoUrl: platformBranding.videoLogoUrl,
      patrocinadores: arenaObj
        ? normalizeSponsors(arenaObj.patrocinadores)
        : normalizeSponsors(brandingVersion?.config?.sponsors || snap?.patrocinadores || []),
      brandingVersion: brandingVersion
        ? {
            id: brandingVersion.id,
            version: brandingVersion.version,
            config: brandingVersion.config,
          }
        : null,
      exportStatus: exportRow
        ? {
            exportId: exportRow.id,
            status: exportRow.status,
            errorMessage:
              exportRow.status === 'failed'
                ? 'Não foi possível preparar a exportação deste vídeo. Tente novamente.'
                : null,
            downloadUrl:
              exportRow.status === 'ready'
                ? `/api/replays/${replay.id}/download?exportId=${exportRow.id}`
                : null,
          }
        : null,
    });
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]/playback:', err);
    return NextResponse.json({ error: 'Erro interno ao carregar replay.' }, { status: 500 });
  }
}
