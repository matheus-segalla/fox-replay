import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateBrandingOverlays } from './branding.js';
import { log } from './logger.js';
import { OVERLAY_LAYOUT_VERSION, getSponsorCycles, normalizeSponsors } from './overlayLayout.js';
import { processVideoWithFfmpeg } from './processor.js';
import { downloadOverlayCached, downloadRawVideo, uploadExportVideo } from './storage.js';
import { validateFinalMp4 } from './validator.js';

async function updateExportStatus(supabase, exportId, fields) {
  if (!exportId) return;
  const { error } = await supabase
    .from('replay_exports')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', exportId);

  if (error) {
    log('warn', 'Falha ao atualizar status de replay_exports', { exportId, error: error.message });
  }
}

function resolveProfileDimensions(profile) {
  if (typeof profile === 'string') {
    if (profile.includes('1920x1080')) {
      return { width: 1920, height: 1080 };
    }
    if (profile.includes('1280x720')) {
      return { width: 1280, height: 720 };
    }
    if (profile.includes('720x1280')) {
      return { width: 720, height: 1280 };
    }
  }
  return { width: 1080, height: 1920 };
}

export async function processSingleJob({
  supabase,
  supabaseUrl,
  job,
  workerId,
  jobTimeoutMs,
  metrics,
}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), `fox-export-${job.id}-`));
  const rawFilePath = path.join(workDir, 'raw.mp4');
  const finalFilePath = path.join(workDir, 'export.mp4');
  const startedAt = Date.now();

  const { width, height } = resolveProfileDimensions(job.branding_snapshot?.export_profile);
  const outputKey = job.output_key || job.final_path;

  // Heartbeat periódico a cada 15s enquanto processa para evitar recuperação falsa
  const heartbeatTimer = setInterval(async () => {
    try {
      await supabase.rpc('heartbeat_video_job', { p_job_id: job.id, p_worker_id: workerId });
    } catch {}
  }, 15_000);

  try {
    log('info', 'Iniciando exportação sob demanda', {
      jobId: job.id,
      exportId: job.export_id || null,
      replayId: job.replay_id,
      tentativa: job.attempts || job.tentativas,
      priority: job.priority ?? null,
      triggerSource: job.trigger_source ?? null,
      rawPath: job.raw_path,
      outputKey,
      resolution: `${width}x${height}`,
    });

    await updateExportStatus(supabase, job.export_id, {
      status: 'processing',
      error_message: null,
    });

    const downloadStart = Date.now();
    await downloadRawVideo(supabase, job.raw_path, rawFilePath);
    const downloadMs = Date.now() - downloadStart;

    const overlayStart = Date.now();
    let overlayCacheHit = false;
    let overlayPlan = null;
    let overlayMatchesTarget = false;

    const overlayKey = job.branding_snapshot?.overlay_key;
    const layoutMatches =
      job.branding_snapshot?.overlay_layout_version === OVERLAY_LAYOUT_VERSION;
    const sponsorCycles = getSponsorCycles(
      normalizeSponsors(job.branding_snapshot?.patrocinadores)
    );
    const canReuseStaticOverlay =
      Boolean(overlayKey) && layoutMatches && sponsorCycles.mode !== 'rotate';

    if (canReuseStaticOverlay) {
      const cachedPath = await downloadOverlayCached(overlayKey, null, {
        onCacheStatus: (hit) => {
          overlayCacheHit = hit;
        },
      }).catch(() => null);
      if (cachedPath) {
        overlayPlan = {
          mode: 'static',
          baseOverlayPath: cachedPath,
          cyclePaths: [],
        };
      }
    }

    if (!overlayPlan) {
      overlayPlan = await generateBrandingOverlays(job.branding_snapshot, workDir, {
        arenaId: job.arena_id ?? job.branding_snapshot?.arena_id ?? null,
        quadraId: job.quadra_id ?? job.branding_snapshot?.quadra_id ?? null,
        width,
        height,
        onCacheStatus: (hit) => {
          overlayCacheHit = hit;
        },
      });
      overlayMatchesTarget = true;
    }
    const overlayMs = Date.now() - overlayStart;

    const ffmpegStart = Date.now();
    const ffmpegInfo = await processVideoWithFfmpeg({
      rawFilePath,
      overlayPlan,
      outputFilePath: finalFilePath,
      width,
      height,
      timeoutMs: jobTimeoutMs,
      overlayMatchesTarget,
    });
    const ffmpegMs = Date.now() - ffmpegStart;

    const validateStart = Date.now();
    const meta = await validateFinalMp4(finalFilePath, {
      expectedWidth: width,
      expectedHeight: height,
    });
    const validateMs = Date.now() - validateStart;

    const uploadStart = Date.now();
    try {
      await uploadExportVideo(supabase, supabaseUrl, outputKey, finalFilePath);
    } catch (uploadErr) {
      if (metrics) metrics.r2UploadFailures += 1;
      throw uploadErr;
    }
    const uploadMs = Date.now() - uploadStart;

    await updateExportStatus(supabase, job.export_id, {
      status: 'ready',
      output_key: outputKey,
      file_size_bytes: meta.sizeBytes,
      error_message: null,
    });

    await supabase
      .from('video_jobs')
      .update({
        status: 'completed',
        output_key: outputKey,
        concluido_em: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        locked_by: null,
        worker_id: null,
        locked_at: null,
        heartbeat_at: null,
        ultimo_erro: null,
        error_message: null,
      })
      .eq('id', job.id);

    const durationMs = Date.now() - startedAt;
    if (metrics) {
      metrics.completedJobs += 1;
      metrics.totalDurationMs += durationMs;
      if (job.trigger_source === 'prerender') {
        metrics.prerenderCompleted = (metrics.prerenderCompleted || 0) + 1;
      } else {
        metrics.manualCompleted = (metrics.manualCompleted || 0) + 1;
      }
    }

    log('info', 'Exportação concluída com sucesso', {
      jobId: job.id,
      exportId: job.export_id || null,
      replayId: job.replay_id,
      priority: job.priority ?? null,
      triggerSource: job.trigger_source ?? null,
      overlayCacheHit,
      rotationStrategy: ffmpegInfo?.rotationStrategy || null,
      audioMode: ffmpegInfo?.audioMode || null,
      downloadMs,
      overlayMs,
      ffmpegMs,
      validateMs,
      uploadMs,
      durationMs,
      sizeBytes: meta.sizeBytes,
    });
  } catch (err) {
    const errMsg = String(err?.message || err).slice(0, 800);
    const tentativas = job.attempts || job.tentativas || 1;
    const maxTentativas = job.max_tentativas || 5;
    const esgotado = tentativas >= maxTentativas;
    const backoffSeconds = Math.min(30 * 2 ** Math.max(0, tentativas - 1), 900);
    const proximaTentativa = new Date(Date.now() + backoffSeconds * 1000).toISOString();

    if (metrics) {
      metrics.failedJobs += 1;
      metrics.lastError = errMsg;
    }

    log('error', 'Falha na exportação sob demanda', {
      jobId: job.id,
      exportId: job.export_id || null,
      replayId: job.replay_id,
      tentativa: tentativas,
      esgotado,
      err: errMsg,
    });

    await supabase
      .from('video_jobs')
      .update({
        status: esgotado ? 'failed' : 'pending',
        proxima_tentativa_em: proximaTentativa,
        locked_by: null,
        worker_id: null,
        locked_at: null,
        heartbeat_at: null,
        updated_at: new Date().toISOString(),
        ultimo_erro: errMsg,
        error_message: errMsg,
      })
      .eq('id', job.id);

    if (esgotado) {
      await updateExportStatus(supabase, job.export_id, {
        status: 'failed',
        error_message: errMsg,
      });
    } else {
      await updateExportStatus(supabase, job.export_id, {
        status: 'pending',
        error_message: null,
      });
    }
  } finally {
    clearInterval(heartbeatTimer);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
