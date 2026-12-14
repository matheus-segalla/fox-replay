import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { verificarRateLimit } from '@/lib/rateLimit';
import { extractR2Key, headR2Object, isR2Configured } from '@/lib/r2Storage';
import { ensureArenaBrandingVersion } from '@/lib/brandingService';
import { isValidUuid } from '@/lib/validators';

const DEFAULT_PROFILE = 'reels_1080x1920';
const ALLOWED_EXPORT_PROFILES = new Set([DEFAULT_PROFILE]);

/**
 * POST /api/replays/[replayId]/export
 * Solicita exportação personalizada sob demanda (idempotente por replay_id + branding_version_id + export_profile).
 */
export async function POST(request, context) {
  const rl = await verificarRateLimit(request, {
    chave: 'replay_export_post',
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas solicitações de exportação. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
  }

  try {
    const rawBody = await request.json().catch(() => ({}));
    const body =
      rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody) ? rawBody : {};

    let exportProfile = DEFAULT_PROFILE;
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
    const { data: replay, error: errReplay } = await supabaseAdmin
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

    const head = await headR2Object(r2Key);
    if (!head.exists || head.contentLength < 50_000) {
      return NextResponse.json(
        { error: 'Vídeo original não encontrado no armazenamento.' },
        { status: 404 }
      );
    }

    let brandingVersionId = replay.branding_version_id || null;
    const arenaObj = replay.quadras?.arenas || null;
    let overlayKey = null;

    if (brandingVersionId) {
      const { data: bv } = await supabaseAdmin
        .from('arena_branding_versions')
        .select('id, overlay_key')
        .eq('id', brandingVersionId)
        .maybeSingle();
      overlayKey = bv?.overlay_key || null;
    }

    if (!brandingVersionId && arenaObj) {
      const bv = await ensureArenaBrandingVersion(supabaseAdmin, arenaObj);
      if (bv) {
        brandingVersionId = bv.id;
        overlayKey = bv.overlay_key;
        await supabaseAdmin
          .from('replays')
          .update({ branding_version_id: brandingVersionId })
          .eq('id', replay.id);
      }
    }

    // Verifica idempotência: replay_id + branding_version_id + export_profile
    let queryExistente = supabaseAdmin
      .from('replay_exports')
      .select('id, status, output_key, error_message')
      .eq('replay_id', replay.id)
      .eq('export_profile', exportProfile);

    if (brandingVersionId) {
      queryExistente = queryExistente.eq('branding_version_id', brandingVersionId);
    } else {
      queryExistente = queryExistente.is('branding_version_id', null);
    }

    const { data: existente } = await queryExistente.maybeSingle();

    if (existente) {
      if (existente.status === 'ready' && existente.output_key) {
        const headExport = await headR2Object(existente.output_key).catch(() => ({ exists: false }));
        if (headExport.exists) {
          return NextResponse.json({
            exportId: existente.id,
            status: 'ready',
            reused: true,
            downloadUrl: `/api/replays/${replay.id}/download?exportId=${existente.id}`,
          });
        }
      }

      if (existente.status === 'pending' || existente.status === 'processing') {
        const { data: jobAtual } = await supabaseAdmin
          .from('video_jobs')
          .select('id, status')
          .eq('export_id', existente.id)
          .maybeSingle();

        return NextResponse.json({
          exportId: existente.id,
          jobId: jobAtual?.id || null,
          status: existente.status,
          reused: true,
        });
      }

      // Se havia falhado, reseta para reprocessar sob demanda
      await supabaseAdmin
        .from('replay_exports')
        .update({ status: 'pending', error_message: null, updated_at: new Date().toISOString() })
        .eq('id', existente.id);
    }

    let exportRecord = existente;
    if (!exportRecord) {
      const { data: criado, error: errExp } = await supabaseAdmin
        .from('replay_exports')
        .insert([
          {
            replay_id: replay.id,
            branding_version_id: brandingVersionId,
            export_profile: exportProfile,
            status: 'pending',
          },
        ])
        .select('id, status')
        .single();

      if (errExp) {
        // Concorrência simultânea: outra requisição criou exatamente agora
        if (errExp.code === '23505') {
          const { data: dup } = await queryExistente.maybeSingle();
          if (dup) {
            return NextResponse.json({
              exportId: dup.id,
              status: dup.status,
              reused: true,
              downloadUrl:
                dup.status === 'ready'
                  ? `/api/replays/${replay.id}/download?exportId=${dup.id}`
                  : null,
            });
          }
        }
        throw errExp;
      }
      exportRecord = criado;
    }

    const outputKey = `exports/${replay.quadra_id}/${replay.id}_${exportProfile}.mp4`;
    const snapshotComOverlay = {
      ...(replay.branding_snapshot || {}),
      overlay_key: overlayKey,
      export_profile: exportProfile,
    };

    const { data: jobExistente } = await supabaseAdmin
      .from('video_jobs')
      .select('id')
      .eq('export_id', exportRecord.id)
      .maybeSingle();

    let jobId = jobExistente?.id || null;

    if (jobId) {
      await supabaseAdmin
        .from('video_jobs')
        .update({
          status: 'pending',
          tentativas: 0,
          attempts: 0,
          locked_by: null,
          worker_id: null,
          locked_at: null,
          heartbeat_at: null,
          proxima_tentativa_em: new Date().toISOString(),
          ultimo_erro: null,
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jobId);
    } else {
      const { data: novoJob, error: errJob } = await supabaseAdmin
        .from('video_jobs')
        .insert([
          {
            export_id: exportRecord.id,
            replay_id: replay.id,
            arena_id: replay.quadras?.arena_id || null,
            quadra_id: replay.quadra_id,
            raw_path: r2Key,
            final_path: outputKey,
            output_key: outputKey,
            branding_snapshot: snapshotComOverlay,
            status: 'pending',
          },
        ])
        .select('id')
        .single();

      if (errJob) throw errJob;
      jobId = novoJob?.id || null;
    }

    return NextResponse.json(
      {
        exportId: exportRecord.id,
        jobId,
        status: 'pending',
        reused: false,
      },
      { status: 202 }
    );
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

  const { replayId } = await context.params;
  if (!isValidUuid(replayId)) {
    return NextResponse.json({ error: 'ID de replay inválido.' }, { status: 400 });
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
