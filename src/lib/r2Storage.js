import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NodeHttpHandler } from '@smithy/node-http-handler';

let cachedR2Client = null;

export function getR2Config() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  const publicUrl = process.env.R2_PUBLIC_URL?.trim()?.replace(/\/$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicUrl) {
    return null;
  }

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
}

export function isR2Configured() {
  return Boolean(getR2Config());
}

function getR2Client() {
  const cfg = getR2Config();
  if (!cfg) {
    throw new Error('Cloudflare R2 não está configurado nas variáveis de ambiente.');
  }

  if (!cachedR2Client) {
    cachedR2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      requestHandler: new NodeHttpHandler({
        connectionTimeout: 5_000,
        requestTimeout: 15_000,
      }),
    });
  }

  return { client: cachedR2Client, cfg };
}

export async function createR2SignedUploadUrl(objectKey, contentType, contentLength = null) {
  const { client, cfg } = getR2Client();
  const cleanKey = objectKey.replace(/^\/+/, '');

  const putParams = {
    Bucket: cfg.bucketName,
    Key: cleanKey,
    ContentType: contentType,
  };

  if (Number.isInteger(contentLength) && contentLength > 0) {
    putParams.ContentLength = contentLength;
  }

  const command = new PutObjectCommand(putParams);

  const signedUrl = await getSignedUrl(client, command, { expiresIn: 900 });
  return {
    path: cleanKey,
    raw_key: cleanKey,
    signedUrl,
    publicUrl: `${cfg.publicUrl}/${cleanKey}`,
    provider: 'r2',
    contentLength: putParams.ContentLength ?? null,
  };
}

export async function headR2Object(objectKey) {
  const { client, cfg } = getR2Client();
  const cleanKey = String(objectKey || '').replace(/^\/+/, '');
  if (!cleanKey) return { exists: false, contentLength: 0, contentType: null };

  try {
    const res = await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: cleanKey,
      })
    );
    return {
      exists: true,
      contentLength: Number(res.ContentLength || 0),
      contentType: res.ContentType || null,
    };
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
      return { exists: false, contentLength: 0, contentType: null };
    }
    throw err;
  }
}

export async function putR2ObjectBuffer(
  objectKey,
  buffer,
  contentType,
  cacheControl = 'public, max-age=31536000, immutable'
) {
  const { client, cfg } = getR2Client();
  const cleanKey = objectKey.replace(/^\/+/, '');

  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: cleanKey,
      Body: buffer,
      ContentType: contentType,
      CacheControl: cacheControl,
    })
  );

  return {
    key: cleanKey,
    publicUrl: `${cfg.publicUrl}/${cleanKey}`,
  };
}

export async function createR2SignedGetUrl(objectKey, expiresInSeconds = 1800) {
  const { client, cfg } = getR2Client();
  const cleanKey = objectKey.replace(/^\/+/, '');

  const command = new GetObjectCommand({
    Bucket: cfg.bucketName,
    Key: cleanKey,
    ResponseCacheControl: 'private, max-age=1800',
    ResponseContentType: 'video/mp4',
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function createR2SignedDownloadUrl(objectKey, filename = 'fox-replay.mp4') {
  const { client, cfg } = getR2Client();
  const cleanKey = objectKey.replace(/^\/+/, '');
  const safeName = String(filename || 'fox-replay.mp4').replace(/[^a-zA-Z0-9._-]/g, '-');

  const command = new GetObjectCommand({
    Bucket: cfg.bucketName,
    Key: cleanKey,
    ResponseContentType: 'video/mp4',
    ResponseContentDisposition: `attachment; filename="${safeName}"`,
  });

  return getSignedUrl(client, command, { expiresIn: 300 });
}

export function extractR2Key(publicUrl) {
  const cfg = getR2Config();
  if (!cfg || !publicUrl || typeof publicUrl !== 'string') return null;

  const prefix = `${cfg.publicUrl}/`;
  if (!publicUrl.startsWith(prefix)) return null;

  return decodeURIComponent(publicUrl.slice(prefix.length).split('?')[0]);
}

export async function deleteR2Objects(keys = []) {
  const validKeys = Array.from(new Set(keys.filter(Boolean)));
  if (validKeys.length === 0) return 0;

  const { client, cfg } = getR2Client();
  let removed = 0;

  for (let i = 0; i < validKeys.length; i += 1000) {
    const batch = validKeys.slice(i, i + 1000);
    await client.send(
      new DeleteObjectsCommand({
        Bucket: cfg.bucketName,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
    removed += batch.length;
  }

  return removed;
}
