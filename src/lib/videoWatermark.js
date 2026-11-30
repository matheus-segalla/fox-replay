/**
 * Utilitário de download direto do MP4 definitivo (sem MediaRecorder / Canvas).
 * O processamento de vídeo, logos e normalização H.264 CFR 30fps agora ocorre
 * integralmente no `video-worker` via FFmpeg, garantindo reprodução fluida no iOS e Android.
 */

function construirUrlDownload(videoUrl, nomeArquivo) {
  try {
    const parsed = new URL(videoUrl);
    if (parsed.pathname.includes('/storage/v1/object/')) {
      parsed.searchParams.set('download', nomeArquivo || 'fox-replay.mp4');
      return parsed.toString();
    }
  } catch {
    // URL relativa ou inválida; usa original
  }
  return videoUrl;
}

export async function baixarVideoDireto({
  videoUrl,
  nomeArquivo = 'fox-replay.mp4',
  onProgresso,
  onStatus,
}) {
  if (!videoUrl) {
    throw new Error('URL do vídeo não informada.');
  }

  onStatus?.('Iniciando download do MP4...');
  onProgresso?.(35);

  const urlComDisposition = construirUrlDownload(videoUrl, nomeArquivo);

  const link = document.createElement('a');
  link.href = urlComDisposition;
  link.download = nomeArquivo;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  onProgresso?.(100);
  onStatus?.('Download iniciado!');
  return true;
}

/**
 * Alias mantido por compatibilidade com chamadas existentes.
 * Não utiliza mais MediaRecorder nem canvas.captureStream().
 */
export async function comporEBaixarVideoComPatrocinadores({
  videoUrl,
  nomeArquivo = 'fox-replay.mp4',
  onProgresso,
  onStatus,
}) {
  return baixarVideoDireto({ videoUrl, nomeArquivo, onProgresso, onStatus });
}
