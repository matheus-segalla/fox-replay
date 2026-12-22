import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { extrairIpCliente, verificarRateLimit } from '@/lib/rateLimit';
import { extractR2Key, isR2Configured } from '@/lib/r2Storage';
import {
  OVERLAY_LAYOUT_VERSION,
  ensureArenaBrandingVersion,
} from '@/lib/brandingService';
import { getPlatformBranding } from '@/lib/platformBranding';
import { normalizeSponsors, sponsorsSignature } from '@/lib/videoOverlayLayout';
import {
  DEFAULT_EXPORT_PROFILE,
  ALLOWED_EXPORT_PROFILES,
  EXPORT_PRIORITY,
  enqueueReplayExport,
} from '@/lib/exportQueue';
import { isValidUuid } from '@/lib/validators';

/**
 * POST /api/replays/[replayId]/export
 * Solicita exportação personalizada sob demanda (idempotente por replay_id + branding_version_id + export_profile).
 */
export async function POST(request, context) {
  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  const rl = await verificarRateLimit(request, {
    chave: 'replay_export_post',
    limite: 20,
    janelaMs: 60_000,
    failClosed: true,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      {
        error: rl.unavailable
          ? 'Serviço de exportação temporariamente indisponível. Tente novamente em instantes.'
          : 'Muitas solicitações de exportação. Aguarde um instante.',
      },
      {
        status: rl.unavailable ? 503 : 429,
        headers: { 'Retry-After': String(rl.retryAfterSegundos) },
      }
    );
  }

  const ipCliente = extrairIpCliente(request);
  const rlPair = await verificarRateLimit(request, {
    chave: 'replay_export_pair',
    identificador: `${ipCliente}:${replayId}`,
    limite: 6,
    janelaMs: 60_000,
    failClosed: true,
  });
  if (!rlPair.permitido) {
    return NextResponse.json(
      {
        error: rlPair.unavailable
          ? 'Serviço de exportação temporariamente indisponível. Tente novamente em instantes.'
          : 'Muitas solicitações para este replay. Aguarde um instante.',
      },
      {
        status: rlPair.unavailable ? 503 : 429,
        headers: { 'Retry-After': String(rlPair.retryAfterSegundos) },
      }
    );
  }

  try {
    const rawBody = await request.json().catch(() => ({}));
    const body =
      rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

    let exportProfile = DEFAULT_EXPORT_PROFILE;
    if (body.export_profile !== undefined && body.export_profile !== null) {
      if (typeof body.export_profile !== 'string') {
        return NextResponse.json(
          { error: 'Parâmetro export_profile inválido.' },
          { status: 400 }
        );
      }
      const normalizedProfile = body.export_profile.trim();
      if (!ALLOWED_EXPORT_PROFILES.has(normalizedProfile)) {
        return NextResponse.json(
          { error: 'Perfil de exportação não suportado.' },
          { status: 400 }
        );
      }
      exportProfile = normalizedProfile;
    }

    const supabaseAdmin = getSupabaseAdmin();
    let { data: replay, error: errReplay } = await supabaseAdmin
      .from('replays')
      .select(`
        id,
        quadra_id,
        video_url,
        raw_video_url,
        raw_key,
        branding_version_id,
        branding_snapshot,
        quadras (
          id,
          arena_id,
          arenas (
            id,
            nome,
            logo_url,
            logo_video_url,
            patrocinadores
          )
        )
      `)
      .eq('id', replayId)
      .maybeSingle();

    if (errReplay && errReplay.code === '42703') {
      const fallbackReplay = await supabaseAdmin
        .from('replays')
        .select(`
          id,
          quadra_id,
          video_url,
          raw_video_url,
          raw_key,
          branding_version_id,
          branding_snapshot,
          quadras (
            id,
            arena_id,
            arenas (
              id,
              nome,
              logo_url,
              patrocinadores
            )
          )
        `)
        .eq('id', replayId)
        .maybeSingle();
      replay = fallbackReplay.data;
      errReplay = fallbackReplay.error;
    }

    if (errReplay || !replay) {
      return NextResponse.json({ error: 'Replay não encontrado.' }, { status: 404 });
    }

    const r2Key =
      replay.raw_key ||
      (isR2Configured()
        ? extractR2Key(
            replay.video_url && replay.video_url.includes('/final/')
              ? replay.video_url
              : replay.raw_video_url || replay.video_url
          )
        : null);

    if (!r2Key || !isR2Configured()) {
      return NextResponse.json(
        { error: 'Arquivo original no R2 indisponível para exportação personalizada.' },
        { status: 422 }
      );
    }

    const platformBranding = await getPlatformBranding(supabaseAdmin);
    const activeFoxLogoUrl = platformBranding.customVideoLogoUrl || null;

    let brandingVersionId = replay.branding_version_id || null;
    const arenaObj = replay.quadras?.arenas || null;
    const activeArenaVideoLogoUrl = arenaObj?.logo_video_url || arenaObj?.logo_url || null;
    let overlayKey = null;

    if (brandingVersionId) {
      const { data: bv } = await supabaseAdmin
        .from('arena_branding_versions')
        .select('id, overlay_key, config')
        .eq('id', brandingVersionId)
        .maybeSingle();

      const bvFoxUrl = bv?.config?.fox_logo?.url || null;
      const bvFoxVersion = bv?.config?.fox_logo?.asset_version || null;
      const bvLayoutVersion = bv?.config?.overlay_layout_version || null;
      const bvArenaUrl = bv?.config?.arena_logo?.url || null;
      const foxLogoAtualizada =
        bv &&
        bvFoxUrl === activeFoxLogoUrl &&
        bvFoxVersion === platformBranding.assetVersion;
      const layoutAtualizado = bvLayoutVersion === OVERLAY_LAYOUT_VERSION;
      const arenaLogoAtualizada = !arenaObj || bvArenaUrl === activeArenaVideoLogoUrl;
      const sponsorsAtualizados =
        !arenaObj ||
        sponsorsSignature(bv?.config?.sponsors) === sponsorsSignature(arenaObj.patrocinadores);

      if (foxLogoAtualizada && arenaLogoAtualizada && layoutAtualizado && sponsorsAtualizados) {
        overlayKey = bv.overlay_key || null;
      } else if (arenaObj) {
        brandingVersionId = null;
      } else {
        overlayKey = bv?.overlay_key || null;
      }
    }

    if (!brandingVersionId && arenaObj) {
      const bv = await ensureArenaBrandingVersion(supabaseAdmin, arenaObj, {
        foxLogoUrl: activeFoxLogoUrl,
      });
      if (bv) {
        brandingVersionId = bv.id;
        overlayKey = bv.overlay_key;
        await supabaseAdmin
          .from('replays')
          .update({ branding_version_id: brandingVersionId })
          .eq('id', replay.id);
      }
    }

    const brandingSnapshotAtualizado = {
      ...(replay.branding_snapshot || {}),
      arena_nome:
        arenaObj?.nome || replay.branding_snapshot?.arena_nome || 'Arena Parceira',
      arena_logo_url:
        activeArenaVideoLogoUrl || replay.branding_snapshot?.arena_logo_url || null,
      fox_logo_url: activeFoxLogoUrl,
      patrocinadores: arenaObj
        ? normalizeSponsors(arenaObj.patrocinadores)
        : normalizeSponsors(replay.branding_snapshot?.patrocinadores),
      overlay_layout_version: OVERLAY_LAYOUT_VERSION,
    };

    const result = await enqueueReplayExport({
      supabaseAdmin,
      replayId: replay.id,
      quadraId: replay.quadra_id,
      arenaId: replay.quadras?.arena_id || null,
      r2Key,
      brandingVersionId,
      overlayKey,
      brandingSnapshot: brandingSnapshotAtualizado,
      exportProfile,
      priority: EXPORT_PRIORITY.MANUAL,
      triggerSource: 'manual',
      verifyReadyInR2: true,
      verifyRawBeforeEnqueue: true,
    });

    if (result.status === 'raw_missing') {
      return NextResponse.json(
        { error: 'Vídeo original não encontrado no armazenamento.' },
        { status: 404 }
      );
    }

    if (result.status === 'failed_cooldown' || result.status === 'failed_max_retries') {
      return NextResponse.json(
        {
          error:
            result.status === 'failed_max_retries'
              ? 'Limite de novas tentativas atingido para este vídeo. Tente novamente mais tarde.'
              : 'Aguarde alguns minutos antes de tentar exportar este vídeo novamente.',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(result.retryAfterSegundos || 300) },
        }
      );
    }

    if (result.status === 'queue_full' || result.status === 'daily_limit_reached') {
      return NextResponse.json(
        { error: 'Fila de exportação temporariamente ocupada. Tente novamente em instantes.' },
        {
          status: 503,
          headers: { 'Retry-After': String(result.retryAfterSegundos || 30) },
        }
      );
    }

    if (result.reused) {
      return NextResponse.json(result);
    }

    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    console.error('Erro em POST /api/replays/[replayId]/export:', err);
    return NextResponse.json(
      { error: 'Erro interno ao solicitar exportação.' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/replays/[replayId]/export?exportId=...
 * Consulta o estado atual da exportação personalizada.
 */
export async function GET(request, context) {
  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  const rl = await verificarRateLimit(request, {
    chave: 'replay_export_get',
    limite: 90,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas consultas de exportação. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const exportId = searchParams.get('exportId');
    const supabaseAdmin = getSupabaseAdmin();

    let query = supabaseAdmin
      .from('replay_exports')
      .select('id, status, output_key, error_message, updated_at')
      .eq('replay_id', replayId);

    if (isValidUuid(exportId)) {
      query = query.eq('id', exportId);
    } else {
      query = query.order('created_at', { ascending: false }).limit(1);
    }

    const { data, error } = await query.maybeSingle();
    if (error || !data) {
      return NextResponse.json({ error: 'Exportação não encontrada.' }, { status: 404 });
    }

    return NextResponse.json({
      exportId: data.id,
      status: data.status,
      errorMessage:
        data.status === 'failed'
          ? 'Não foi possível preparar a exportação deste vídeo. Tente novamente.'
          : null,
      downloadUrl:
        data.status === 'ready' && data.output_key
          ? `/api/replays/${replayId}/download?exportId=${data.id}`
          : null,
    });
  } catch (err) {
    console.error('Erro em GET /api/replays/[replayId]/export:', err);
    return NextResponse.json({ error: 'Erro ao consultar exportação.' }, { status: 500 });
  }
}
