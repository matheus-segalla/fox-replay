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

function resolveMaxVideoDurationSeconds() {
  const parsed = Number.parseInt(String(process.env.MAX_VIDEO_DURATION_SECONDS ?? '120'), 10);
  if (!Number.isFinite(parsed)) return 120;
  return Math.min(600, Math.max(10, parsed));
}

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
 * Executa o FFmpeg usando o overlay PNG base (1 passada) + ciclos opcionais de patrocinadores
 * e gera o MP4 compatível com iOS Safari, Android, WhatsApp e desktop.
 */
export async function processVideoWithFfmpeg({
  rawFilePath,
  overlayPath = null,
  overlayPlan = null,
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

  const maxDurationSec = resolveMaxVideoDurationSeconds();
  if (!Number.isFinite(inputMeta.duration) || inputMeta.duration <= 0 || inputMeta.duration > maxDurationSec) {
    throw new Error(`Vídeo original fora do limite permitido de duração (máx. ${maxDurationSec}s).`);
  }

  const maxDim = Math.max(inputMeta.width || 0, inputMeta.height || 0);
  const minDim = Math.min(inputMeta.width || 0, inputMeta.height || 0);
  if (minDim <= 0 || maxDim > 3840 || minDim > 2160) {
    throw new Error(
      `Resolução de entrada não suportada (${inputMeta.width}x${inputMeta.height}; máximo 4K).`
    );
  }

  const preset = resolveFfmpegPreset();
  const crf = resolveFfmpegCrf();
  const threads = resolveFfmpegThreads();

  const resolvedBasePath = overlayPlan?.baseOverlayPath || overlayPath;
  const cyclePaths = Array.isArray(overlayPlan?.cyclePaths) ? overlayPlan.cyclePaths : [];
  const isRotate = overlayPlan?.mode === 'rotate' && cyclePaths.length > 1;
  const rotateIntervalSec = Math.max(1, Number(overlayPlan?.rotateIntervalSec || 5));
  const crossfadeSec = Math.max(0.1, Math.min(0.4, Number(overlayPlan?.crossfadeSec || 0.3)));
  const sponsorBandY = Math.max(0, Math.round(Number(overlayPlan?.sponsorBandY || 0)));

  let overlayExact = Boolean(overlayMatchesTarget);
  if (!overlayExact && resolvedBasePath) {
    const ovMeta = await sharp(resolvedBasePath).metadata().catch(() => null);
    if (ovMeta?.width === width && ovMeta?.height === height) {
      overlayExact = true;
    }
  }

  const bgFilter =
    inputMeta.width === width && inputMeta.height === height
      ? '[0:v]setsar=1[bg]'
      : `[0:v]crop='min(iw,ih*${width}/${height})':'min(ih,iw*${height}/${width})',scale=${width}:${height}:flags=bilinear,setsar=1[bg]`;

  const args = ['-y', '-loglevel', 'error', '-i', rawFilePath, '-i', resolvedBasePath];

  let filterComplex = '';
  let rotationStrategy = 'static';

  if (!isRotate) {
    const overlayFilter = overlayExact
      ? '[bg][1:v]overlay=0:0:format=auto[vout]'
      : `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[vout]`;
    filterComplex = `${bgFilter};${overlayFilter}`;
  } else {
    const duration = Math.max(1, Number(inputMeta.duration || 30));
    const numSegments = Math.max(1, Math.ceil(duration / rotateIntervalSec));
    const k = cyclePaths.length;

    if (numSegments === 1) {
      args.push('-i', cyclePaths[0]);
      const baseCompose = overlayExact
        ? '[bg][1:v]overlay=0:0:format=auto[base]'
        : `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[base]`;
      filterComplex = `${bgFilter};${baseCompose};[base][2:v]overlay=0:${sponsorBandY}:format=auto[vout]`;
      rotationStrategy = 'single_segment';
    } else if (numSegments <= 24) {
      const segParts = [];
      const concatInputs = [];
      for (let i = 0; i < numSegments; i++) {
        const isLast = i === numSegments - 1;
        const nominalDur = isLast
          ? Math.max(0.5, duration - i * rotateIntervalSec + 0.5)
          : rotateIntervalSec;
        const cyclePath = cyclePaths[i % k];
        args.push('-loop', '1', '-framerate', '30', '-t', nominalDur.toFixed(3), '-i', cyclePath);

        const inputIdx = 2 + i;
        const fades = ['format=rgba'];
        if (i > 0 && nominalDur > crossfadeSec * 2) {
          fades.push(`fade=t=in:st=0:d=${crossfadeSec.toFixed(2)}:alpha=1`);
        }
        if (!isLast && nominalDur > crossfadeSec * 2) {
          const fadeOutStart = Math.max(0, nominalDur - crossfadeSec);
          fades.push(`fade=t=out:st=${fadeOutStart.toFixed(2)}:d=${crossfadeSec.toFixed(2)}:alpha=1`);
        }
        segParts.push(`[${inputIdx}:v]${fades.join(',')}[sp_${i}]`);
        concatInputs.push(`[sp_${i}]`);
      }

      const baseCompose = overlayExact
        ? '[bg][1:v]overlay=0:0:format=auto[base]'
        : `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[base]`;

      filterComplex = [
        bgFilter,
        baseCompose,
        ...segParts,
        `${concatInputs.join('')}concat=n=${numSegments}:v=1:a=0[sp_stream]`,
        `[base][sp_stream]overlay=0:${sponsorBandY}:format=auto:shortest=1[vout]`,
      ].join(';');
      rotationStrategy = 'concat_fade';
    } else {
      // Fallback para vídeos muito longos (>120s): limita inputs a K arquivos únicos
      const loopDur = (duration + 1).toFixed(2);
      const baseCompose = overlayExact
        ? '[bg][1:v]overlay=0:0:format=auto[b0]'
        : `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[b0]`;
      const chain = [bgFilter, baseCompose];

      for (let c = 0; c < k; c++) {
        args.push('-loop', '1', '-framerate', '30', '-t', loopDur, '-i', cyclePaths[c]);
        const inLabel = `b${c}`;
        const outLabel = c === k - 1 ? 'vout' : `b${c + 1}`;
        const inputIdx = 2 + c;
        chain.push(
          `[${inLabel}][${inputIdx}:v]overlay=0:${sponsorBandY}:format=auto:shortest=1:enable='eq(mod(floor(t/${rotateIntervalSec}),${k}),${c})'[${outLabel}]`
        );
      }
      filterComplex = chain.join(';');
      rotationStrategy = 'enable_modulo';
    }
  }

  args.push('-filter_complex', filterComplex, '-map', '[vout]');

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
    rotationStrategy,
  };
}
