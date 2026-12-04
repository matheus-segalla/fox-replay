import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { probeVideo } from './validator.js';

const execFileAsync = promisify(execFile);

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
}) {
  const inputMeta = await probeVideo(rawFilePath);
  if (!inputMeta.hasVideo) {
    throw new Error('Vídeo original não possui stream de vídeo.');
  }

  const args = [
    '-y',
    '-loglevel', 'error',
    '-i', rawFilePath,
    '-i', overlayPath,
    '-filter_complex',
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1[bg];` +
      `[1:v]scale=${width}:${height}[ov];` +
      `[bg][ov]overlay=0:0:format=auto[vout]`,
    '-map', '[vout]',
  ];

  if (inputMeta.hasAudio) {
    args.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '44100', '-b:a', '128k');
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level', '4.1',
    '-preset', 'superfast',
    '-crf', '22',
    '-maxrate', '4500k',
    '-bufsize', '9000k',
    '-pix_fmt', 'yuv420p',
    '-r', '30',
    '-fps_mode', 'cfr',
    '-g', '30',
    '-keyint_min', '30',
    '-sc_threshold', '0',
    '-movflags', '+faststart',
    outputFilePath
  );

  await execFileAsync('ffmpeg', args, { timeout: timeoutMs });
}
