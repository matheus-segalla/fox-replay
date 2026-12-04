import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { log } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FOX_LOGO_PATH = path.resolve(__dirname, '../assets/logo-fox-escudo.png');
const CACHE_DIR = path.join(os.tmpdir(), 'fox-replay-image-cache');

const WIDTH = 720;
const HEIGHT = 1280;

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchImageCached(url) {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return null;
  }

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const hash = crypto.createHash('sha256').update(url).digest('hex');
  const cacheFile = path.join(CACHE_DIR, `${hash}.bin`);

  try {
    const stat = await fs.stat(cacheFile);
    // Cache válido por 1 hora
    if (Date.now() - stat.mtimeMs < 3600_000) {
      return await fs.readFile(cacheFile);
    }
  } catch {
    // Cache miss
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 64) return null;

    await fs.writeFile(cacheFile, buf).catch(() => {});
    return buf;
  } catch (err) {
    log('warn', 'Falha ao baixar imagem de branding', { url, err: err.message });
    return null;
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
  return [outPath];
}
