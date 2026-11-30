import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateBrandingOverlays } from './branding.js';
import { log } from './logger.js';
import { processVideoWithFfmpeg } from './processor.js';
import { deleteRawVideo, downloadRawVideo, uploadFinalVideo } from './storage.js';
import { validateFinalMp4 } from './validator.js';

async function updateReplayStatus(supabase, replayId, fields) {
  const { error } = await supabase.from('replays').update(fields).eq('id', replayId);
  if (error) {
    log('warn', 'Falha ao atualizar status do replay', { replayId, error: error.message });
  }
}

export async function processSingleJob({
  supabase,
  supabaseUrl,
  job,
  jobTimeoutMs,
  deleteRawAfterSuccess,
}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), `fox-job-${job.id}-`));
  const rawFilePath = path.join(workDir, 'raw.mp4');
  const finalFilePath = path.join(workDir, 'final.mp4');
  const startedAt = Date.now();

  try {
    log('info', 'Iniciando processamento de job', {
      jobId: job.id,
      replayId: job.replay_id,
      tentativa: job.tentativas,
      rawPath: job.raw_path,
    });

    await updateReplayStatus(supabase, job.replay_id, { status: 'processing', erro_processamento: null });

    await downloadRawVideo(supabase, job.raw_path, rawFilePath);

    const overlayPaths = await generateBrandingOverlays(job.branding_snapshot, workDir);

    await processVideoWithFfmpeg({
      rawFilePath,
      overlayPaths,
      outputFilePath: finalFilePath,
      timeoutMs: jobTimeoutMs,
    });

    await updateReplayStatus(supabase, job.replay_id, { status: 'validating' });
    const meta = await validateFinalMp4(finalFilePath);

    await updateReplayStatus(supabase, job.replay_id, { status: 'uploading' });
    const finalPublicUrl = await uploadFinalVideo(supabase, supabaseUrl, job.final_path, finalFilePath);

    await updateReplayStatus(supabase, job.replay_id, {
      status: 'ready',
      video_url: finalPublicUrl,
      video_metadata: meta,
      erro_processamento: null,
    });

    await supabase
      .from('video_jobs')
      .update({
        status: 'completed',
        concluido_em: new Date().toISOString(),
        locked_by: null,
        locked_at: null,
        ultimo_erro: null,
      })
      .eq('id', job.id);

    if (deleteRawAfterSuccess) {
      await deleteRawVideo(supabase, job.raw_path).catch((err) => {
        log('warn', 'Não foi possível remover bruto após sucesso', { rawPath: job.raw_path, err: err.message });
      });
    }

    log('info', 'Job concluído com sucesso', {
      jobId: job.id,
      replayId: job.replay_id,
      durationMs: Date.now() - startedAt,
      sizeBytes: meta.sizeBytes,
    });
  } catch (err) {
    const errMsg = String(err?.message || err).slice(0, 800);
    const esgotado = job.tentativas >= (job.max_tentativas || 5);
    const backoffSeconds = Math.min(30 * 2 ** Math.max(0, job.tentativas - 1), 900);
    const proximaTentativa = new Date(Date.now() + backoffSeconds * 1000).toISOString();

    log('error', 'Falha ao processar job', {
      jobId: job.id,
      replayId: job.replay_id,
      tentativa: job.tentativas,
      esgotado,
      err: errMsg,
    });

    await supabase
      .from('video_jobs')
      .update({
        status: esgotado ? 'failed' : 'pending',
        proxima_tentativa_em: proximaTentativa,
        locked_by: null,
        locked_at: null,
        ultimo_erro: errMsg,
      })
      .eq('id', job.id);

    await updateReplayStatus(supabase, job.replay_id, {
      status: esgotado ? 'failed' : 'captured',
      erro_processamento: errMsg,
    });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
