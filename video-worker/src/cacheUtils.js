import fs from 'node:fs/promises';
import path from 'node:path';

const lastPruneByDir = new Map();

/**
 * Limpa diretórios de cache temporários por TTL e teto de espaço/quantidade (LRU/FIFO simples).
 * Inclui throttle para evitar varreduras em disco a cada leitura/escrita.
 */
export async function pruneCacheDir(
  dirPath,
  {
    maxBytes = 100 * 1024 * 1024, // 100 MB
    maxFiles = 200,
    maxAgeMs = 24 * 3600_000, // 24 horas
    minIntervalMs = 5 * 60_000, // 5 minutos
  } = {}
) {
  const agora = Date.now();
  const ultima = lastPruneByDir.get(dirPath) || 0;
  if (agora - ultima < minIntervalMs) {
    return;
  }
  lastPruneByDir.set(dirPath, agora);

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const arquivos = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dirPath, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (agora - stat.mtimeMs > maxAgeMs) {
          await fs.unlink(fullPath).catch(() => {});
          continue;
        }
        arquivos.push({
          fullPath,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      } catch {
        // Arquivo já removido concorrentemente
      }
    }

    let totalBytes = arquivos.reduce((acc, f) => acc + f.size, 0);
    if (arquivos.length <= maxFiles && totalBytes <= maxBytes) {
      return;
    }

    // Ordena do mais antigo para o mais recente (LRU/FIFO por mtime)
    arquivos.sort((a, b) => a.mtimeMs - b.mtimeMs);

    let restantes = arquivos.length;
    for (const arq of arquivos) {
      if (restantes <= maxFiles && totalBytes <= maxBytes) break;
      await fs.unlink(arq.fullPath).catch(() => {});
      totalBytes -= arq.size;
      restantes -= 1;
    }
  } catch {
    // Diretório ainda não existe ou inacessível
  }
}
