import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { log } from './logger.js';
import { pruneCacheDir } from './cacheUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FOX_LOGO_PATH = path.resolve(__dirname, '../assets/logo-fox-escudo.png');
const CACHE_DIR = path.join(os.tmpdir(), 'fox-replay-image-cache');

const WIDTH = 720;
const HEIGHT = 1280;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
]);
const SUPABASE_MEDIA_PREFIX = '/storage/v1/object/public/midia-arenas/';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseOriginSafe(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isAllowedBrandingImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let target;
  try {
    target = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (target.protocol !== 'https:' && target.protocol !== 'http:') return false;
  if (target.username || target.password) return false;
  if (/%2e|%2f|%5c/i.test(target.pathname)) return false;

  const supabaseCandidates = [
    process.env.SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ];
  for (const candidate of supabaseCandidates) {
    const supa = parseOriginSafe(candidate);
    if (
      supa &&
      target.origin === supa.origin &&
      target.pathname.startsWith(SUPABASE_MEDIA_PREFIX)
    ) {
      return true;
    }
  }

  const r2 = parseOriginSafe(process.env.R2_PUBLIC_URL);
  if (r2 && target.origin === r2.origin) {
    const r2BasePath = r2.pathname.replace(/\/+$/, '');
    if (
      !r2BasePath ||
      target.pathname === r2BasePath ||
      target.pathname.startsWith(`${r2BasePath}/`)
    ) {
      return true;
    }
  }

  return false;
}

async function readResponseBufferWithLimit(res, maxBytes) {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await res.body?.cancel?.().catch(() => {});
      return null;
    }
  }

  if (!res.body || typeof res.body.getReader !== 'function') {
    return null;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes < 64) return null;
  return Buffer.concat(chunks, totalBytes);
}

async function fetchImageCached(url) {
  if (!url || typeof url !== 'string') {
    return null;
  }

  if (!isAllowedBrandingImageUrl(url)) {
    log('warn', 'URL de imagem de branding bloqueada pela allowlist', { url });
    return null;
  }

  const normalizedUrl = url.trim();
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(normalizedUrl).digest('hex');
  const cacheFile = path.join(CACHE_DIR, `${hash}.bin`);

  try {
    const stat = await fs.stat(cacheFile);
    // Cache válido por 1 hora e dentro do limite de tamanho
    if (
      Date.now() - stat.mtimeMs < 3600_000 &&
      stat.size >= 64 &&
      stat.size <= MAX_IMAGE_BYTES
    ) {
      return await fs.readFile(cacheFile);
    }
  } catch {
    // Cache miss
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(normalizedUrl, {
      signal: controller.signal,
      redirect: 'error',
    });

    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      return null;
    }

    const contentType = (res.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
      await res.body?.cancel?.().catch(() => {});
      log('warn', 'Content-Type de imagem de branding não permitido', {
        url: normalizedUrl,
        contentType,
      });
      return null;
    }

    const buf = await readResponseBufferWithLimit(res, MAX_IMAGE_BYTES);
    if (!buf) {
      log('warn', 'Imagem de branding inválida ou acima do limite de 5 MB', {
        url: normalizedUrl,
      });
      return null;
    }

    await fs.writeFile(cacheFile, buf).catch(() => {});
    await pruneCacheDir(CACHE_DIR, {
      maxBytes: 100 * 1024 * 1024,
      maxFiles: 200,
      maxAgeMs: 24 * 3600_000,
    });
    return buf;
  } catch (err) {
    log('warn', 'Falha ao baixar imagem de branding', {
      url: normalizedUrl,
      err: err.message,
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resizeContainPng(inputBuffer, maxWidth, maxHeight) {
  try {
    return await sharp(inputBuffer)
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

function buildBaseSvg({ arenaNome, hasArenaLogo }) {
  const safeArena = escapeXml((arenaNome || 'Arena Parceira').toUpperCase().slice(0, 26));

  const arenaPill = hasArenaLogo
    ? ''
    : `
      <rect x="430" y="170" width="266" height="72" rx="18" fill="#000000" fill-opacity="0.65" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" />
      <text x="563" y="213" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="900">${safeArena}</text>
    `;

  return Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      ${arenaPill}
    </svg>
  `);
}

/**
 * Gera o overlay PNG transparente 720x1280 contendo apenas as logos do topo
 * (Fox Replay à esquerda + logo/nome da Arena à direita).
 */
export async function generateBrandingOverlays(brandingSnapshot, workDir) {
  const arenaNome = brandingSnapshot?.arena_nome || 'Arena Parceira';
  const arenaLogoUrl = brandingSnapshot?.arena_logo_url || null;

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const overlayKey = crypto
    .createHash('sha256')
    .update(`${arenaNome}|${arenaLogoUrl || ''}`)
    .digest('hex');
  const cachedOverlayPath = path.join(CACHE_DIR, `overlay_top_${overlayKey}.png`);
  const outPath = path.join(workDir, 'overlay_0.png');

  try {
    const stat = await fs.stat(cachedOverlayPath);
    if (Date.now() - stat.mtimeMs < 3600_000) {
      await fs.copyFile(cachedOverlayPath, outPath);
      return [outPath];
    }
  } catch {
    // Cache miss
  }

  const foxRaw = await fs.readFile(FOX_LOGO_PATH).catch(() => null);
  const foxPng = foxRaw ? await resizeContainPng(foxRaw, 118, 118) : null;

  const arenaRaw = await fetchImageCached(arenaLogoUrl);
  const arenaPng = arenaRaw ? await resizeContainPng(arenaRaw, 260, 118) : null;

  const composites = [];

  if (foxPng) {
    composites.push({ input: foxPng, left: 24, top: 147 });
  }

  if (arenaPng) {
    const meta = await sharp(arenaPng).metadata();
    const w = meta.width || 120;
    const h = meta.height || 118;
    composites.push({
      input: arenaPng,
      left: Math.max(24, WIDTH - 24 - w),
      top: Math.round(143 + (128 - h) / 2),
    });
  }

  const baseSvg = buildBaseSvg({
    arenaNome,
    hasArenaLogo: Boolean(arenaPng),
  });

  await sharp(baseSvg).composite(composites).png().toFile(outPath);
  await fs.copyFile(outPath, cachedOverlayPath).catch(() => {});
  await pruneCacheDir(CACHE_DIR, {
    maxBytes: 100 * 1024 * 1024,
    maxFiles: 200,
    maxAgeMs: 24 * 3600_000,
  });
  return [outPath];
}
