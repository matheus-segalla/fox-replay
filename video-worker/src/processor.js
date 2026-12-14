import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { probeVideo } from './validator.js';

const execFileAsync = promisify(execFile);

const ALLOWED_FFMPEG_PRESETS = new Set([
  'ultrafast',
  'superfast',
  'veryfast',
  'faster',
  'fast',
]);

function resolveFfmpegPreset() {
  const raw = String(process.env.FFMPEG_PRESET || 'superfast').trim().toLowerCase();
  return ALLOWED_FFMPEG_PRESETS.has(raw) ? raw : 'superfast';
}

function resolveFfmpegCrf() {
  const parsed = Number.parseInt(String(process.env.FFMPEG_CRF ?? '23'), 10);
  if (!Number.isFinite(parsed) || parsed < 18 || parsed > 28) {
    return 23;
  }
  return parsed;
}

function resolveFfmpegThreads() {
  const raw = process.env.FFMPEG_THREADS;
  if (raw !== undefined && String(raw).trim() !== '') {
    const parsed = Number.parseInt(String(raw).trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  const concurrency = Math.max(1, Number.parseInt(process.env.WORKER_CONCURRENCY || '1', 10) || 1);
  if (concurrency <= 1) {
    return 0;
  }
  const cpuCount = Math.max(1, os.cpus()?.length || 1);
  return Math.max(1, Math.floor(cpuCount / concurrency));
}

/**
 * Executa o FFmpeg usando o overlay PNG pré-composto (1 passada)
 * e gera o MP4 compatível com iOS Safari, Android e desktop.
 */
export async function processVideoWithFfmpeg({
  rawFilePath,
  overlayPath,
  outputFilePath,
  width = 1080,
  height = 1920,
  timeoutMs = 240_000,
  overlayMatchesTarget = false,
}) {
  const inputMeta = await probeVideo(rawFilePath);
  if (!inputMeta.hasVideo) {
    throw new Error('Vídeo original não possui stream de vídeo.');
  }

  const preset = resolveFfmpegPreset();
  const crf = resolveFfmpegCrf();
  const threads = resolveFfmpegThreads();

  let overlayExact = Boolean(overlayMatchesTarget);
  if (!overlayExact && overlayPath) {
    const ovMeta = await sharp(overlayPath).metadata().catch(() => null);
    if (ovMeta?.width === width && ovMeta?.height === height) {
      overlayExact = true;
    }
  }

  const bgFilter =
    inputMeta.width === width && inputMeta.height === height
      ? '[0:v]setsar=1[bg]'
      : `[0:v]crop='min(iw,ih*${width}/${height})':'min(ih,iw*${height}/${width})',scale=${width}:${height}:flags=bilinear,setsar=1[bg]`;

  const overlayFilter = overlayExact
    ? '[bg][1:v]overlay=0:0:format=auto[vout]'
    : `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[vout]`;

  const args = [
    '-y',
    '-loglevel', 'error',
    '-i', rawFilePath,
    '-i', overlayPath,
    '-filter_complex',
    `${bgFilter};${overlayFilter}`,
    '-map', '[vout]',
  ];

  let audioMode = 'none';
  if (inputMeta.hasAudio && inputMeta.audioCodec === 'aac') {
    args.push('-map', '0:a:0', '-c:a', 'copy');
    audioMode = 'copy';
  } else if (inputMeta.hasAudio) {
    args.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '44100', '-b:a', '128k');
    audioMode = 'reencode_aac';
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level', '4.1',
    '-preset', preset,
    '-crf', String(crf),
    '-maxrate', '4500k',
    '-bufsize', '9000k',
    '-pix_fmt', 'yuv420p',
    '-r', '30',
    '-fps_mode', 'cfr',
    '-g', '60',
    '-keyint_min', '60',
    '-sc_threshold', '0',
    '-movflags', '+faststart',
    '-threads', String(threads),
    outputFilePath
  );

  await execFileAsync('ffmpeg', args, { timeout: timeoutMs });

  return {
    preset,
    crf,
    threads,
    audioMode,
    overlayExact,
  };
}
