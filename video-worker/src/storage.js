import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';

const BUCKET = 'replays';
const OVERLAY_CACHE_DIR = path.join(os.tmpdir(), 'fox-replay-overlay-cache');

let cachedR2 = null;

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
      }),
    };
  }

  return cachedR2;
}

/**
 * Baixa o MP4 original do Cloudflare R2 (ou Supabase Storage legado) sem alterá-lo.
 */
export async function downloadRawVideo(supabase, rawPath, destFilePath) {
  const r2 = getR2();
  if (r2) {
    const res = await r2.client.send(
      new GetObjectCommand({ Bucket: r2.bucketName, Key: rawPath })
    );
    if (!res.Body) {
      throw new Error(`Falha ao baixar vídeo original do R2 (${rawPath}): corpo vazio.`);
    }
    const readable = typeof res.Body.transformToWebStream === 'function'
      ? Readable.fromWeb(res.Body.transformToWebStream())
      : res.Body;
    await pipeline(readable, createWriteStream(destFilePath));
    return;
  }

  const { data, error } = await supabase.storage.from(BUCKET).download(rawPath);
  if (error || !data) {
    throw new Error(`Falha ao baixar vídeo original (${rawPath}): ${error?.message || 'sem dados'}`);
  }

  const nodeReadable = Readable.fromWeb(data.stream());
  await pipeline(nodeReadable, createWriteStream(destFilePath));
}

/**
 * Baixa e cacheia em disco o overlay PNG pré-composto da versão de branding.
 */
export async function downloadOverlayCached(overlayKey, destFilePath) {
  const r2 = getR2();
  if (!r2 || !overlayKey) return false;

  await fs.mkdir(OVERLAY_CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(overlayKey).digest('hex');
  const cacheFile = path.join(OVERLAY_CACHE_DIR, `${hash}.png`);

  try {
    const stat = await fs.stat(cacheFile);
    if (stat.size > 100) {
      await fs.copyFile(cacheFile, destFilePath);
      return true;
    }
  } catch {
    // Cache miss
  }

  const res = await r2.client.send(
    new GetObjectCommand({ Bucket: r2.bucketName, Key: overlayKey })
  );
  if (!res.Body) return false;

  const readable = typeof res.Body.transformToWebStream === 'function'
    ? Readable.fromWeb(res.Body.transformToWebStream())
    : res.Body;
  await pipeline(readable, createWriteStream(cacheFile));
  await fs.copyFile(cacheFile, destFilePath);
  return true;
}

/**
 * Faz upload do MP4 personalizado validado para o Cloudflare R2 (ou Supabase Storage).
 */
export async function uploadExportVideo(supabase, supabaseUrl, outputKey, sourceFilePath) {
  const fileBuffer = await fs.readFile(sourceFilePath);
  const r2 = getR2();

  if (r2) {
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucketName,
        Key: outputKey,
        Body: fileBuffer,
        ContentType: 'video/mp4',
        CacheControl: 'public, max-age=432000',
      })
    );
    return `${r2.publicUrl}/${outputKey}`;
  }

  const { error } = await supabase.storage.from(BUCKET).upload(outputKey, fileBuffer, {
    contentType: 'video/mp4',
    cacheControl: 'public, max-age=432000',
    upsert: true,
  });

  if (error) {
    throw new Error(`Falha ao enviar exportação (${outputKey}): ${error.message}`);
  }

  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${outputKey}`;
}
