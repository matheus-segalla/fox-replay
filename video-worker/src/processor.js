import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { probeVideo } from './validator.js';

const execFileAsync = promisify(execFile);

/**
 * Executa o FFmpeg para compor o template 9:16 (720x1280) com branding
 * e gerar o MP4 final H.264 High@4.1 CFR 30fps com +faststart.
 */
export async function processVideoWithFfmpeg({
  rawFilePath,
  overlayPaths,
  outputFilePath,
  timeoutMs = 240_000,
}) {
  const inputMeta = await probeVideo(rawFilePath);
  if (!inputMeta.hasVideo) {
    throw new Error('Vídeo bruto não possui stream de vídeo.');
  }

  const args = ['-y', '-loglevel', 'error', '-i', rawFilePath];
  for (const overlayPath of overlayPaths) {
    args.push('-i', overlayPath);
  }

  const baseFilter = '[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1[bg]';
  let filterComplex;

  if (overlayPaths.length === 1) {
    filterComplex = `${baseFilter};[bg][1:v]overlay=0:0:format=auto[vout]`;
  } else {
    filterComplex =
      `${baseFilter};` +
      `[bg][1:v]overlay=0:0:format=auto:enable='eq(mod(floor(t/4),2),0)'[v1];` +
      `[v1][2:v]overlay=0:0:format=auto:enable='eq(mod(floor(t/4),2),1)'[vout]`;
  }

  args.push(
    '-filter_complex', filterComplex,
    '-map', '[vout]',
  );

  if (inputMeta.hasAudio) {
    args.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '44100', '-b:a', '128k');
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-level', '4.1',
    '-preset', 'ultrafast',
    '-crf', '24',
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
