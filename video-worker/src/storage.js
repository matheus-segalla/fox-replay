import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { pruneCacheDir } from './cacheUtils.js';

const BUCKET = 'replays';
const OVERLAY_CACHE_DIR = path.join(os.tmpdir(), 'fox-replay-overlay-cache');
const MAX_RAW_VIDEO_BYTES = Math.max(
  1024 * 1024,
  parseInt(process.env.MAX_RAW_VIDEO_BYTES || String(100 * 1024 * 1024), 10)
);

let cachedR2 = null;

function createByteLimitTransform(maxBytes) {
  let seen = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      seen += chunk.length;
      if (seen > maxBytes) {
        callback(new Error(`Arquivo de vídeo excedeu o limite máximo permitido (${maxBytes} bytes).`));
        return;
      }
      callback(null, chunk);
    },
  });
}

function getR2() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  const publicUrl = process.env.R2_PUBLIC_URL?.trim()?.replace(/\/$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicUrl) {
    return null;
  }

  if (!cachedR2) {
    cachedR2 = {
      bucketName,
      publicUrl,
      client: new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
        requestHandler: new NodeHttpHandler({
          connectionTimeout: 10_000,
          requestTimeout: 120_000,
        }),
      }),
    };
  }

  return cachedR2;
}

/**
 * Baixa o MP4 original do Cloudflare R2 (ou Supabase Storage legado) sem alterá-lo,
 * impondo teto estrito de bytes durante a leitura em stream.
 */
export async function downloadRawVideo(supabase, rawPath, destFilePath) {
  const r2 = getR2();
  try {
    if (r2) {
      const res = await r2.client.send(
        new GetObjectCommand({ Bucket: r2.bucketName, Key: rawPath })
      );
      if (!res.Body) {
        throw new Error(`Falha ao baixar vídeo original do R2 (${rawPath}): corpo vazio.`);
      }
      if (typeof res.ContentLength === 'number' && res.ContentLength > MAX_RAW_VIDEO_BYTES) {
        res.Body.destroy?.();
        throw new Error(
          `Vídeo original excede o limite de ${MAX_RAW_VIDEO_BYTES} bytes (${res.ContentLength}).`
        );
      }
      const readable =
        typeof res.Body.transformToWebStream === 'function'
          ? Readable.fromWeb(res.Body.transformToWebStream())
          : res.Body;
      await pipeline(readable, createByteLimitTransform(MAX_RAW_VIDEO_BYTES), createWriteStream(destFilePath));
      return;
    }

    const { data, error } = await supabase.storage.from(BUCKET).download(rawPath);
    if (error || !data) {
      throw new Error(`Falha ao baixar vídeo original (${rawPath}): ${error?.message || 'sem dados'}`);
    }
    if (typeof data.size === 'number' && data.size > MAX_RAW_VIDEO_BYTES) {
      throw new Error(`Vídeo original excede o limite de ${MAX_RAW_VIDEO_BYTES} bytes (${data.size}).`);
    }

    const nodeReadable = Readable.fromWeb(data.stream());
    await pipeline(
      nodeReadable,
      createByteLimitTransform(MAX_RAW_VIDEO_BYTES),
      createWriteStream(destFilePath)
    );
  } catch (err) {
    await fs.unlink(destFilePath).catch(() => {});
    throw err;
  }
}

/**
 * Baixa e cacheia em disco (de forma atômica) o overlay PNG pré-composto da versão de branding,
 * aplicando eviction LRU/TTL periódica no diretório temporário.
 * Se `destFilePath` for informado, copia para ele e retorna `true` (retrocompatível);
 * se omitido (`null`), retorna diretamente o caminho `cacheFile`.
 */
export async function downloadOverlayCached(overlayKey, destFilePath = null, { onCacheStatus } = {}) {
  const r2 = getR2();
  if (!r2 || !overlayKey) return destFilePath ? false : null;

  await fs.mkdir(OVERLAY_CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(overlayKey).digest('hex');
  const cacheFile = path.join(OVERLAY_CACHE_DIR, `${hash}.png`);

  try {
    const stat = await fs.stat(cacheFile);
    if (stat.size > 100 && Date.now() - stat.mtimeMs < 24 * 3600_000) {
      onCacheStatus?.(true);
      if (destFilePath) {
        await fs.copyFile(cacheFile, destFilePath);
        return true;
      }
      return cacheFile;
    }
  } catch {
    // Cache miss
  }

  onCacheStatus?.(false);

  const res = await r2.client.send(
    new GetObjectCommand({ Bucket: r2.bucketName, Key: overlayKey })
  );
  if (!res.Body) return destFilePath ? false : null;

  const tmpFile = `${cacheFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const readable =
      typeof res.Body.transformToWebStream === 'function'
        ? Readable.fromWeb(res.Body.transformToWebStream())
        : res.Body;
    await pipeline(readable, createByteLimitTransform(10 * 1024 * 1024), createWriteStream(tmpFile));
    const tmpStat = await fs.stat(tmpFile);
    if (tmpStat.size <= 100) {
      throw new Error(`Overlay baixado inválido ou vazio (${tmpStat.size} bytes).`);
    }
    await fs.rename(tmpFile, cacheFile);
  } catch (err) {
    await fs.unlink(tmpFile).catch(() => {});
    throw err;
  }

  await pruneCacheDir(OVERLAY_CACHE_DIR, {
    maxBytes: 100 * 1024 * 1024,
    maxFiles: 200,
    maxAgeMs: 24 * 3600_000,
  });

  if (destFilePath) {
    await fs.copyFile(cacheFile, destFilePath);
    return true;
  }
  return cacheFile;
}

/**
 * Faz upload em stream do MP4 personalizado validado para o Cloudflare R2 (ou Supabase Storage),
 * sem carregar o vídeo inteiro em memória RAM.
 */
export async function uploadExportVideo(supabase, supabaseUrl, outputKey, sourceFilePath) {
  const stat = await fs.stat(sourceFilePath);
  const r2 = getR2();

  if (r2) {
    const fileStream = createReadStream(sourceFilePath);
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucketName,
        Key: outputKey,
        Body: fileStream,
        ContentLength: stat.size,
        ContentType: 'video/mp4',
        CacheControl: 'public, max-age=432000, immutable',
      })
    );
    return `${r2.publicUrl}/${outputKey}`;
  }

  const fileStream = createReadStream(sourceFilePath);
  const { error } = await supabase.storage.from(BUCKET).upload(outputKey, fileStream, {
    contentType: 'video/mp4',
    cacheControl: 'public, max-age=432000, immutable',
    upsert: true,
    duplex: 'half',
  });

  if (error) {
    throw new Error(`Falha ao enviar exportação (${outputKey}): ${error.message}`);
  }

  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${outputKey}`;
}
