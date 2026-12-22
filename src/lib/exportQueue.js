import { headR2Object, isR2Configured } from '@/lib/r2Storage';
import { cacheGetString, cacheIncrWithTtl } from '@/lib/redisCache';
import { MIN_VIDEO_BYTES } from '@/lib/uploadLimits';

export const DEFAULT_EXPORT_PROFILE = 'reels_1080x1920';
export const ALLOWED_EXPORT_PROFILES = new Set([DEFAULT_EXPORT_PROFILE]);

export const EXPORT_PRIORITY = {
  PRERENDER: 10,
  MANUAL: 100,
};

const READY_R2_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_AUTO_PRERENDER_MAX_PENDING = 20;
const MIN_AUTO_PRERENDER_MAX_PENDING = 1;
const MAX_AUTO_PRERENDER_MAX_PENDING = 200;

function parseEnvIntClamped(raw, fallback, min, max) {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function getManualExportMaxPending() {
  return parseEnvIntClamped(process.env.EXPORT_MANUAL_MAX_PENDING, 40, 5, 500);
}

export function getDailyExportGlobalLimit() {
  return parseEnvIntClamped(process.env.EXPORT_DAILY_GLOBAL_LIMIT, 1500, 50, 50000);
}

export function getFailedExportCooldownMs() {
  return parseEnvIntClamped(process.env.EXPORT_FAILED_COOLDOWN_SECONDS, 300, 60, 3600) * 1000;
}

export function getFailedExportMaxResets() {
  return parseEnvIntClamped(process.env.EXPORT_FAILED_MAX_RESETS, 3, 1, 20);
}

export function isAutoPrerenderEnabled() {
  return process.env.ENABLE_AUTO_PRERENDER !== 'false';
}

export function getAutoPrerenderMaxPending() {
  const raw = process.env.AUTO_PRERENDER_MAX_PENDING;
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_AUTO_PRERENDER_MAX_PENDING;
  }
  return Math.min(
    MAX_AUTO_PRERENDER_MAX_PENDING,
    Math.max(MIN_AUTO_PRERENDER_MAX_PENDING, parsed)
  );
}

function isRecentReadyExport(updatedAt) {
  if (!updatedAt) return false;
  const ts = Date.parse(updatedAt);
  return Number.isFinite(ts) && Date.now() - ts < READY_R2_VERIFY_TTL_MS;
}

function buildDownloadUrl(replayId, exportId) {
  return `/api/replays/${replayId}/download?exportId=${exportId}`;
}

function buildExistingExportQuery(supabaseAdmin, replayId, brandingVersionId, exportProfile) {
  let query = supabaseAdmin
    .from('replay_exports')
    .select('id, status, output_key, error_message, updated_at')
    .eq('replay_id', replayId)
    .eq('export_profile', exportProfile);

  if (brandingVersionId) {
    query = query.eq('branding_version_id', brandingVersionId);
  } else {
    query = query.is('branding_version_id', null);
  }

  return query;
}

async function promotePendingVideoJob(supabaseAdmin, exportId) {
  const { data: jobAtual } = await supabaseAdmin
    .from('video_jobs')
    .select('id, status, proxima_tentativa_em')
    .eq('export_id', exportId)
    .maybeSingle();

  if (!jobAtual) {
    return { jobId: null, promoted: false };
  }

  if (jobAtual.status !== 'pending') {
    return { jobId: jobAtual.id, promoted: false };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nextAttemptMs = jobAtual.proxima_tentativa_em
    ? Date.parse(jobAtual.proxima_tentativa_em)
    : Number.NaN;
  const proximaTentativaIso =
    Number.isFinite(nextAttemptMs) && nextAttemptMs < nowMs
      ? jobAtual.proxima_tentativa_em
      : nowIso;

  const { error: errPromote } = await supabaseAdmin
    .from('video_jobs')
    .update({
      priority: EXPORT_PRIORITY.MANUAL,
      trigger_source: 'manual',
      proxima_tentativa_em: proximaTentativaIso,
      updated_at: nowIso,
    })
    .eq('export_id', exportId)
    .eq('status', 'pending');

  if (!errPromote) {
    return { jobId: jobAtual.id, promoted: true };
  }

  // Fallback silencioso caso a migration 014 ainda não tenha sido aplicada
  if (errPromote.code === '42703') {
    await supabaseAdmin
      .from('video_jobs')
      .update({
        proxima_tentativa_em: proximaTentativaIso,
        updated_at: nowIso,
      })
      .eq('export_id', exportId)
      .eq('status', 'pending');
    return { jobId: jobAtual.id, promoted: false };
  }

  console.warn('Aviso ao promover prioridade do job na fila:', errPromote.message || errPromote);
  return { jobId: jobAtual.id, promoted: false };
}

async function findJobIdForExport(supabaseAdmin, exportId) {
  const { data: jobAtual } = await supabaseAdmin
    .from('video_jobs')
    .select('id')
    .eq('export_id', exportId)
    .maybeSingle();
  return jobAtual?.id || null;
}

/**
 * Enfileira (ou reutiliza de forma idempotente) uma exportação personalizada em `replay_exports` + `video_jobs`.
 * - Promove jobs `pending` de `prerender` (10) para `manual` (100) quando solicitado manualmente.
 * - Mantém fallback seguro (código SQL `42703`) caso a migration `014` ainda não esteja aplicada.
 */
export async function enqueueReplayExport({
  supabaseAdmin,
  replayId,
  quadraId,
  arenaId = null,
  r2Key,
  brandingVersionId = null,
  overlayKey = null,
  brandingSnapshot = {},
  exportProfile = DEFAULT_EXPORT_PROFILE,
  priority = EXPORT_PRIORITY.MANUAL,
  triggerSource = 'manual',
  verifyReadyInR2 = true,
  verifyRawBeforeEnqueue = false,
}) {
  const { data: existente } = await buildExistingExportQuery(
    supabaseAdmin,
    replayId,
    brandingVersionId,
    exportProfile
  ).maybeSingle();

  if (existente) {
    if (existente.status === 'ready' && existente.output_key) {
      if (!verifyReadyInR2 || isRecentReadyExport(existente.updated_at)) {
        return {
          exportId: existente.id,
          status: 'ready',
          reused: true,
          downloadUrl: buildDownloadUrl(replayId, existente.id),
        };
      }

      const headExport = await headR2Object(existente.output_key).catch(() => ({
        exists: false,
      }));
      if (headExport.exists) {
        return {
          exportId: existente.id,
          status: 'ready',
          reused: true,
          downloadUrl: buildDownloadUrl(replayId, existente.id),
        };
      }
    }

    if (existente.status === 'pending') {
      if (priority === EXPORT_PRIORITY.MANUAL) {
        const { jobId, promoted } = await promotePendingVideoJob(
          supabaseAdmin,
          existente.id
        );
        return {
          exportId: existente.id,
          jobId,
          status: 'pending',
          reused: true,
          promoted: Boolean(promoted),
        };
      }

      const jobId = await findJobIdForExport(supabaseAdmin, existente.id);
      return {
        exportId: existente.id,
        jobId,
        status: 'pending',
        reused: true,
        promoted: false,
      };
    }

    if (existente.status === 'processing') {
      const jobId = await findJobIdForExport(supabaseAdmin, existente.id);
      return {
        exportId: existente.id,
        jobId,
        status: 'processing',
        reused: true,
      };
    }

    if (existente.status === 'failed' && triggerSource === 'prerender') {
      return {
        exportId: existente.id,
        status: 'failed',
        reused: true,
      };
    }

    if (existente.status === 'failed' && triggerSource === 'manual') {
      const updatedMs = existente.updated_at ? Date.parse(existente.updated_at) : Number.NaN;
      const cooldownMs = getFailedExportCooldownMs();
      if (Number.isFinite(updatedMs)) {
        const elapsedMs = Date.now() - updatedMs;
        if (elapsedMs < cooldownMs) {
          return {
            exportId: existente.id,
            status: 'failed_cooldown',
            reused: true,
            retryAfterSegundos: Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000)),
          };
        }
      }

      const maxResets = getFailedExportMaxResets();
      const failResetsRead = await cacheGetString(`exp:fail_resets:${existente.id}`);
      const failResetsCount = failResetsRead.ok
        ? Number.parseInt(failResetsRead.value || '0', 10) || 0
        : 0;
      if (failResetsRead.ok && failResetsCount >= maxResets) {
        return {
          exportId: existente.id,
          status: 'failed_max_retries',
          reused: true,
          retryAfterSegundos: 3600,
        };
      }
    }
  }

  // Backpressure global antes de tocar R2 ou consumir cota diária
  if (triggerSource === 'manual') {
    const maxPending = getManualExportMaxPending();
    const { count: pendingCount, error: errQueueCount } = await supabaseAdmin
      .from('video_jobs')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'processing']);

    if (!errQueueCount && typeof pendingCount === 'number' && pendingCount >= maxPending) {
      return {
        status: 'queue_full',
        reused: false,
        retryAfterSegundos: 30,
      };
    }
  }

  // Só valida o objeto raw no R2 quando realmente for necessário criar ou reenfileirar um job
  if (verifyRawBeforeEnqueue) {
    const headRaw = await headR2Object(r2Key);
    if (!headRaw.exists || headRaw.contentLength < MIN_VIDEO_BYTES) {
      return {
        status: 'raw_missing',
        reused: false,
      };
    }
  }

  // Contabiliza cota diária e reset de falha apenas após confirmar fila disponível e raw existente
  if (triggerSource === 'manual') {
    const diaUtc = new Date().toISOString().slice(0, 10);
    const dailyCount = await cacheIncrWithTtl(`exp:daily:${diaUtc}`, 90_000);
    if (dailyCount.ok && dailyCount.value > getDailyExportGlobalLimit()) {
      return {
        status: 'daily_limit_reached',
        reused: false,
        retryAfterSegundos: 300,
      };
    }

    if (existente?.status === 'failed') {
      await cacheIncrWithTtl(`exp:fail_resets:${existente.id}`, 86_400);
    }
  }

  const nowIso = new Date().toISOString();
  let exportRecord = existente;

  if (exportRecord) {
    // Caso `failed` (manual) ou `ready` (>24h) cujo arquivo sumiu no R2: reseta para `pending`
    const { error: errReset } = await supabaseAdmin
      .from('replay_exports')
      .update({
        status: 'pending',
        error_message: null,
        updated_at: nowIso,
      })
      .eq('id', exportRecord.id);

    if (errReset) throw errReset;
  } else {
    const { data: criado, error: errExp } = await supabaseAdmin
      .from('replay_exports')
      .insert([
        {
          replay_id: replayId,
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
        const { data: dup } = await buildExistingExportQuery(
          supabaseAdmin,
          replayId,
          brandingVersionId,
          exportProfile
        ).maybeSingle();

        if (dup) {
          if (dup.status === 'pending' && priority === EXPORT_PRIORITY.MANUAL) {
            const { jobId, promoted } = await promotePendingVideoJob(
              supabaseAdmin,
              dup.id
            );
            return {
              exportId: dup.id,
              jobId,
              status: 'pending',
              reused: true,
              promoted: Boolean(promoted),
            };
          }

          const jobId =
            dup.status === 'pending' || dup.status === 'processing'
              ? await findJobIdForExport(supabaseAdmin, dup.id)
              : null;

          return {
            exportId: dup.id,
            jobId,
            status: dup.status,
            reused: true,
            promoted: false,
            downloadUrl:
              dup.status === 'ready' ? buildDownloadUrl(replayId, dup.id) : null,
          };
        }
      }
      throw errExp;
    }

    exportRecord = criado;
  }

  const outputKey = `exports/${quadraId}/${replayId}_${exportProfile}.mp4`;
  const snapshotComOverlay = {
    ...(brandingSnapshot || {}),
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
    const baseUpdate = {
      status: 'pending',
      tentativas: 0,
      attempts: 0,
      locked_by: null,
      worker_id: null,
      locked_at: null,
      heartbeat_at: null,
      proxima_tentativa_em: nowIso,
      ultimo_erro: null,
      error_message: null,
      updated_at: nowIso,
    };

    let { error: errUpd } = await supabaseAdmin
      .from('video_jobs')
      .update({
        ...baseUpdate,
        priority,
        trigger_source: triggerSource,
      })
      .eq('id', jobId);

    if (errUpd && errUpd.code === '42703') {
      const fallbackUpd = await supabaseAdmin
        .from('video_jobs')
        .update(baseUpdate)
        .eq('id', jobId);
      errUpd = fallbackUpd.error;
    }

    if (errUpd) throw errUpd;
  } else {
    const baseJob = {
      export_id: exportRecord.id,
      replay_id: replayId,
      arena_id: arenaId || null,
      quadra_id: quadraId,
      raw_path: r2Key,
      final_path: outputKey,
      output_key: outputKey,
      branding_snapshot: snapshotComOverlay,
      status: 'pending',
    };

    let { data: novoJob, error: errJob } = await supabaseAdmin
      .from('video_jobs')
      .insert([
        {
          ...baseJob,
          priority,
          trigger_source: triggerSource,
        },
      ])
      .select('id')
      .single();

    if (errJob && errJob.code === '42703') {
      const fallbackIns = await supabaseAdmin
        .from('video_jobs')
        .insert([baseJob])
        .select('id')
        .single();
      novoJob = fallbackIns.data;
      errJob = fallbackIns.error;
    }

    if (errJob) {
      if (errJob.code === '23505') {
        if (priority === EXPORT_PRIORITY.MANUAL) {
          const promotedRes = await promotePendingVideoJob(
            supabaseAdmin,
            exportRecord.id
          );
          return {
            exportId: exportRecord.id,
            jobId: promotedRes.jobId,
            status: 'pending',
            reused: true,
            promoted: Boolean(promotedRes.promoted),
          };
        }
        const existingJobId = await findJobIdForExport(
          supabaseAdmin,
          exportRecord.id
        );
        return {
          exportId: exportRecord.id,
          jobId: existingJobId,
          status: 'pending',
          reused: true,
          promoted: false,
        };
      }
      throw errJob;
    }

    jobId = novoJob?.id || null;
  }

  return {
    exportId: exportRecord.id,
    jobId,
    status: 'pending',
    reused: false,
  };
}

/**
 * Enfileira pré-renderização em baixa prioridade (`priority = 10`, `trigger_source = 'prerender'`)
 * com kill-switch (`ENABLE_AUTO_PRERENDER`) e controle de backpressure (`AUTO_PRERENDER_MAX_PENDING`).
 * Nunca propaga exceção para não impactar a rota de publicação do totem.
 */
export async function enqueueAutoPrerender({
  supabaseAdmin,
  replayId,
  quadraId,
  arenaId = null,
  r2Key,
  brandingVersionId = null,
  overlayKey = null,
  brandingSnapshot = {},
}) {
  try {
    if (!isAutoPrerenderEnabled()) {
      return { skipped: true, reason: 'disabled' };
    }

    if (!isR2Configured()) {
      return { skipped: true, reason: 'r2_not_configured' };
    }

    if (!r2Key) {
      return { skipped: true, reason: 'missing_r2_key' };
    }

    const maxPending = getAutoPrerenderMaxPending();
    const { count, error: errCount } = await supabaseAdmin
      .from('video_jobs')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'processing']);

    if (errCount) {
      console.warn(
        'Aviso ao consultar backpressure da fila de pré-render:',
        errCount.message || errCount
      );
      return { skipped: true, reason: 'queue_count_error' };
    }

    if (typeof count === 'number' && count >= maxPending) {
      return {
        skipped: true,
        reason: 'queue_backpressure',
        pendingCount: count,
      };
    }

    return await enqueueReplayExport({
      supabaseAdmin,
      replayId,
      quadraId,
      arenaId,
      r2Key,
      brandingVersionId,
      overlayKey,
      brandingSnapshot,
      exportProfile: DEFAULT_EXPORT_PROFILE,
      priority: EXPORT_PRIORITY.PRERENDER,
      triggerSource: 'prerender',
      verifyReadyInR2: false,
      verifyRawBeforeEnqueue: false,
    });
  } catch (err) {
    console.warn(
      'Aviso ao enfileirar pré-renderização automática:',
      err?.message || err
    );
    return { skipped: true, reason: 'error' };
  }
}
