import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Inspeciona um arquivo MP4 com ffprobe e retorna metadados estruturados.
 */
export async function probeVideo(filePath) {
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v', 'error',
      '-show_entries', 'format=duration,size,bit_rate:stream=index,codec_type,codec_name,profile,pix_fmt,width,height,r_frame_rate,avg_frame_rate',
      '-of', 'json',
      filePath,
    ],
    { timeout: 20_000 }
  );

  const parsed = JSON.parse(stdout || '{}');
  const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
  const video = streams.find((s) => s.codec_type === 'video') || null;
  const audio = streams.find((s) => s.codec_type === 'audio') || null;
  const format = parsed.format || {};

  return {
    duration: Number(format.duration || 0),
    sizeBytes: Number(format.size || 0),
    bitRate: Number(format.bit_rate || 0),
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    videoCodec: video?.codec_name || null,
    videoProfile: video?.profile || null,
    pixFmt: video?.pix_fmt || null,
    width: Number(video?.width || 0),
    height: Number(video?.height || 0),
    rFrameRate: video?.r_frame_rate || null,
    avgFrameRate: video?.avg_frame_rate || null,
    audioCodec: audio?.codec_name || null,
  };
}

/**
 * Valida o MP4 exportado:
 * - Codec H.264, yuv420p, dimensões esperadas, 30 fps CFR, duração > 2s
 * - Teste rápido de decodificação via `ffmpeg -v error -t 3 -i ... -f null -`
 */
export async function validateFinalMp4(filePath, { expectedWidth = 1080, expectedHeight = 1920 } = {}) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size < 100_000) {
    throw new Error(`MP4 exportado inválido ou muito pequeno (${stat.size} bytes).`);
  }

  const meta = await probeVideo(filePath);

  if (!meta.hasVideo) {
    throw new Error('MP4 exportado sem stream de vídeo.');
  }
  if (meta.videoCodec !== 'h264') {
    throw new Error(`Codec inválido: ${meta.videoCodec} (esperado h264).`);
  }
  if (meta.pixFmt !== 'yuv420p') {
    throw new Error(`Pixel format inválido: ${meta.pixFmt} (esperado yuv420p).`);
  }
  if (meta.width !== expectedWidth || meta.height !== expectedHeight) {
    throw new Error(`Resolução inválida: ${meta.width}x${meta.height} (esperado ${expectedWidth}x${expectedHeight}).`);
  }
  if (meta.duration < 2.0) {
    throw new Error(`Duração inválida no MP4 exportado: ${meta.duration}s.`);
  }
  if (meta.rFrameRate !== '30/1') {
    throw new Error(`FPS inválido: ${meta.rFrameRate} (esperado 30/1 CFR).`);
  }

  await execFileAsync(
    'ffmpeg',
    ['-v', 'error', '-t', '3', '-i', filePath, '-f', 'null', '-'],
    { timeout: 30_000 }
  );

  return meta;
}
