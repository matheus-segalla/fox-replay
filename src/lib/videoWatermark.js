/**
 * Utilitário de download direto do MP4 definitivo (sem MediaRecorder / Canvas).
 * O processamento de vídeo, logos e normalização H.264 CFR 30fps ocorre
 * integralmente no `video-worker` via FFmpeg, garantindo reprodução fluida no iOS e Android.
 */

function ehUrlSupabaseStorage(videoUrl) {
  try {
    const parsed = new URL(videoUrl);
    return parsed.pathname.includes('/storage/v1/object/');
  } catch {
    return false;
  }
}

function construirUrlDownloadSupabase(videoUrl, nomeArquivo) {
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

  if (ehUrlSupabaseStorage(videoUrl)) {
    const urlComDisposition = construirUrlDownloadSupabase(videoUrl, nomeArquivo);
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

  // Para Cloudflare R2 (cross-origin), baixa o MP4 pronto e dispara download/share nativo
  const resposta = await fetch(videoUrl, { mode: 'cors' });
  if (!resposta.ok) {
    throw new Error(`Falha ao baixar vídeo (${resposta.status}).`);
  }

  const blob = await resposta.blob();
  onProgresso?.(90);

  if (typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const arquivo = new File([blob], nomeArquivo, { type: 'video/mp4' });
      if (navigator.canShare({ files: [arquivo] })) {
        await navigator.share({
          files: [arquivo],
          title: 'FOX Replay',
        });
        onProgresso?.(100);
        onStatus?.('Compartilhamento/salvamento concluído!');
        return true;
      }
    } catch (errShare) {
      if (errShare?.name === 'AbortError') {
        onProgresso?.(100);
        return true;
      }
    }
  }

  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 5000);

  onProgresso?.(100);
  onStatus?.('Download concluído!');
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
