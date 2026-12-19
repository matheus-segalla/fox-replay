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
const FOX_LOGO_ASSET_VERSION = '2026-shield-v3';
const OVERLAY_LAYOUT_VERSION = '2026-align-v2';
const CACHE_DIR = path.join(os.tmpdir(), 'fox-replay-image-cache');

const DEFAULT_WIDTH = 1080;
const DEFAULT_HEIGHT = 1920;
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

async function resizeInsidePng(inputBuffer, maxWidth, maxHeight) {
  try {
    return await sharp(inputBuffer)
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: 'inside',
      })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

function normalizePatrocinadores(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((p) => p && p.ativo !== false && (p.logo_url || p.nome))
    .map((p) => ({
      nome: typeof p.nome === 'string' ? p.nome.trim() : '',
      logo_url: typeof p.logo_url === 'string' ? p.logo_url.trim() : '',
    }));
}

function buildBaseSvg({ arenaNome, hasArenaLogo, width, height }) {
  const safeArena = escapeXml((arenaNome || 'Arena Parceira').toUpperCase().slice(0, 26));
  const sx = width / 720;
  const sy = height / 1280;
  const s = Math.min(sx, sy);

  const arenaPill = hasArenaLogo
    ? ''
    : `
      <rect x="${Math.round(430 * sx)}" y="${Math.round(170 * sy)}" width="${Math.round(266 * sx)}" height="${Math.round(72 * sy)}" rx="${Math.round(18 * s)}" fill="#000000" fill-opacity="0.65" stroke="#ffffff" stroke-opacity="0.22" stroke-width="${Math.max(1, Math.round(2 * s))}" />
      <text x="${Math.round(563 * sx)}" y="${Math.round(213 * sy)}" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(20 * s)}" font-weight="900">${safeArena}</text>
    `;

  return Buffer.from(`
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      ${arenaPill}
    </svg>
  `);
}

/**
 * Gera o overlay PNG transparente nas dimensões alvo (padrão 1080x1920)
 * contendo as logos do topo (Fox Replay à esquerda + logo/nome da Arena à direita),
 * com cache atômico em disco.
 */
export async function generateBrandingOverlays(
  brandingSnapshot,
  _workDir,
  {
    arenaId = null,
    quadraId = null,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    onCacheStatus = null,
  } = {}
) {
  const targetWidth = Number.isFinite(width) && width > 0 ? Math.round(width) : DEFAULT_WIDTH;
  const targetHeight = Number.isFinite(height) && height > 0 ? Math.round(height) : DEFAULT_HEIGHT;
  const arenaNome = brandingSnapshot?.arena_nome || 'Arena Parceira';
  const arenaLogoUrl = brandingSnapshot?.arena_logo_url || null;
  const foxLogoUrl =
    typeof brandingSnapshot?.fox_logo_url === 'string' && brandingSnapshot.fox_logo_url.trim()
      ? brandingSnapshot.fox_logo_url.trim()
      : null;
  const patrocinadores = normalizePatrocinadores(brandingSnapshot?.patrocinadores);

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const canonicalKey = JSON.stringify({
    arenaId: arenaId ?? brandingSnapshot?.arena_id ?? null,
    quadraId: quadraId ?? brandingSnapshot?.quadra_id ?? null,
    width: targetWidth,
    height: targetHeight,
    arenaNome,
    arenaLogoUrl: arenaLogoUrl || null,
    foxLogoUrl,
    foxLogoAssetVersion: FOX_LOGO_ASSET_VERSION,
    overlayLayoutVersion: OVERLAY_LAYOUT_VERSION,
    patrocinadores,
  });
  const overlayKey = crypto.createHash('sha256').update(canonicalKey).digest('hex');
  const cachedOverlayPath = path.join(CACHE_DIR, `overlay_top_${overlayKey}.png`);

  try {
    const stat = await fs.stat(cachedOverlayPath);
    if (stat.size > 100 && Date.now() - stat.mtimeMs < 3600_000) {
      onCacheStatus?.(true);
      return [cachedOverlayPath];
    }
  } catch {
    // Cache miss
  }

  onCacheStatus?.(false);

  const sx = targetWidth / 720;
  const sy = targetHeight / 1280;
  const s = Math.min(sx, sy);

  const foxRaw =
    (foxLogoUrl ? await fetchImageCached(foxLogoUrl) : null) ||
    (await fs.readFile(FOX_LOGO_PATH).catch(() => null));
  const foxSize = Math.round(88 * s);
  const foxPng = foxRaw ? await resizeInsidePng(foxRaw, foxSize, foxSize) : null;

  const arenaRaw = await fetchImageCached(arenaLogoUrl);
  const arenaPng = arenaRaw
    ? await resizeInsidePng(arenaRaw, Math.round(260 * sx), Math.round(118 * sy))
    : null;

  const composites = [];
  const marginX = Math.round(24 * sx);
  const topBandY = 147 * sy;

  if (foxPng) {
    const foxMeta = await sharp(foxPng).metadata();
    const foxH = foxMeta.height || foxSize;
    composites.push({
      input: foxPng,
      left: marginX,
      top: Math.round(topBandY + (128 * sy - foxH) / 2),
    });
  }

  if (arenaPng) {
    const meta = await sharp(arenaPng).metadata();
    const w = meta.width || Math.round(120 * sx);
    const h = meta.height || Math.round(118 * sy);
    composites.push({
      input: arenaPng,
      left: Math.max(marginX, targetWidth - marginX - w),
      top: Math.round(topBandY + (128 * sy - h) / 2),
    });
  }

  const baseSvg = buildBaseSvg({
    arenaNome,
    hasArenaLogo: Boolean(arenaPng),
    width: targetWidth,
    height: targetHeight,
  });

  const tmpPath = `${cachedOverlayPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await sharp(baseSvg).composite(composites).png().toFile(tmpPath);
    const tmpStat = await fs.stat(tmpPath);
    if (tmpStat.size <= 100) {
      throw new Error(`Overlay PNG gerado inválido (${tmpStat.size} bytes).`);
    }
    await fs.rename(tmpPath, cachedOverlayPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  await pruneCacheDir(CACHE_DIR, {
    maxBytes: 100 * 1024 * 1024,
    maxFiles: 200,
    maxAgeMs: 24 * 3600_000,
  });
  return [cachedOverlayPath];
}
