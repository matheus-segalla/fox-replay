import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const BUCKET = 'replays';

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
 * Baixa o MP4 bruto do Cloudflare R2 (quando configurado) ou do Supabase Storage.
 */
export async function downloadRawVideo(supabase, rawPath, destFilePath) {
  const r2 = getR2();
  if (r2) {
    const res = await r2.client.send(
      new GetObjectCommand({ Bucket: r2.bucketName, Key: rawPath })
    );
    if (!res.Body) {
      throw new Error(`Falha ao baixar vídeo bruto do R2 (${rawPath}): corpo vazio.`);
    }
    const readable = typeof res.Body.transformToWebStream === 'function'
      ? Readable.fromWeb(res.Body.transformToWebStream())
      : res.Body;
    await pipeline(readable, createWriteStream(destFilePath));
    return;
  }

  const { data, error } = await supabase.storage.from(BUCKET).download(rawPath);
  if (error || !data) {
    throw new Error(`Falha ao baixar vídeo bruto (${rawPath}): ${error?.message || 'sem dados'}`);
  }

  const nodeReadable = Readable.fromWeb(data.stream());
  await pipeline(nodeReadable, createWriteStream(destFilePath));
}

/**
 * Faz upload do MP4 final validado para o Cloudflare R2 (quando configurado) ou Supabase Storage.
 * Retorna a URL pública definitiva.
 */
export async function uploadFinalVideo(supabase, supabaseUrl, finalPath, sourceFilePath) {
  const fileBuffer = await fs.readFile(sourceFilePath);
  const r2 = getR2();

  if (r2) {
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucketName,
        Key: finalPath,
        Body: fileBuffer,
        ContentType: 'video/mp4',
        CacheControl: 'public, max-age=432000',
      })
    );
    return `${r2.publicUrl}/${finalPath}`;
  }

  const { error } = await supabase.storage.from(BUCKET).upload(finalPath, fileBuffer, {
    contentType: 'video/mp4',
    cacheControl: 'public, max-age=432000',
    upsert: true,
  });

  if (error) {
    throw new Error(`Falha ao enviar vídeo final (${finalPath}): ${error.message}`);
  }

  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${finalPath}`;
}

/**
 * Remove o arquivo bruto após processamento bem-sucedido.
 */
export async function deleteRawVideo(supabase, rawPath) {
  const r2 = getR2();
  if (r2) {
    await r2.client.send(
      new DeleteObjectCommand({ Bucket: r2.bucketName, Key: rawPath })
    );
    return;
  }

  const { error } = await supabase.storage.from(BUCKET).remove([rawPath]);
  if (error) {
    throw new Error(`Falha ao remover bruto (${rawPath}): ${error.message}`);
  }
}
