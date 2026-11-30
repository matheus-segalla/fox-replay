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

function buildBaseSvg({ arenaNome, hasArenaLogo, pairSponsors }) {
  const safeArena = escapeXml((arenaNome || 'Arena Parceira').toUpperCase().slice(0, 26));

  const arenaPill = hasArenaLogo
    ? ''
    : `
      <rect x="430" y="168" width="266" height="72" rx="18" fill="#000000" fill-opacity="0.65" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2" />
      <text x="563" y="211" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="900">${safeArena}</text>
    `;

  const cardPositions = [24, 370]; // 2 cards de 326x172 com gap de 20px
  const cardsSvg = cardPositions
    .map((x, idx) => {
      const pat = pairSponsors[idx];
      const cardY = 975;
      const cardW = 326;
      const cardH = 172;
      const centerX = x + cardW / 2;

      let inner = '';
      if (pat && pat.hasLogo) {
        inner = ''; // Imagem composta via sharp
      } else if (pat && pat.nome) {
        const safePat = escapeXml(String(pat.nome).toUpperCase().slice(0, 22));
        inner = `<text x="${centerX}" y="${cardY + 94}" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="900">${safePat}</text>`;
      } else {
        inner = `
          <text x="${centerX}" y="${cardY + 76}" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="19" font-weight="900" letter-spacing="1.5">ANUNCIE</text>
          <text x="${centerX}" y="${cardY + 110}" text-anchor="middle" fill="#FF9900" font-family="Arial, Helvetica, sans-serif" font-size="23" font-weight="900">Aqui!</text>
        `;
      }

      return `
        <rect x="${x}" y="${cardY}" width="${cardW}" height="${cardH}" rx="20" fill="#070709" fill-opacity="0.72" stroke="#FF9900" stroke-opacity="0.55" stroke-width="2" />
        ${inner}
      `;
    })
    .join('\n');

  return Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      ${arenaPill}
      ${cardsSvg}
    </svg>
  `);
}

/**
 * Gera os overlays PNG transparentes 720x1280 para o vídeo.
 * Retorna array com 1 ou 2 caminhos de arquivo PNG.
 */
export async function generateBrandingOverlays(brandingSnapshot, workDir) {
  const arenaNome = brandingSnapshot?.arena_nome || 'Arena Parceira';
  const arenaLogoUrl = brandingSnapshot?.arena_logo_url || null;
  const patrocinadores = Array.isArray(brandingSnapshot?.patrocinadores)
    ? brandingSnapshot.patrocinadores.filter((p) => p && p.ativo !== false && (p.logo_url || p.nome))
    : [];

  const foxRaw = await fs.readFile(FOX_LOGO_PATH).catch(() => null);
  const foxPng = foxRaw ? await resizeContainPng(foxRaw, 118, 118) : null;

  const arenaRaw = await fetchImageCached(arenaLogoUrl);
  const arenaPng = arenaRaw ? await resizeContainPng(arenaRaw, 260, 118) : null;

  const needsSecondPair = patrocinadores.length > 2;
  const pairs = needsSecondPair
    ? [patrocinadores.slice(0, 2), patrocinadores.slice(2, 4)]
    : [patrocinadores.slice(0, 2)];

  const overlayPaths = [];

  for (let pIdx = 0; pIdx < pairs.length; pIdx++) {
    const pair = pairs[pIdx];
    const resolvedPair = [];
    const composites = [];

    if (foxPng) {
      composites.push({ input: foxPng, left: 24, top: 145 });
    }

    if (arenaPng) {
      const meta = await sharp(arenaPng).metadata();
      const w = meta.width || 120;
      const h = meta.height || 118;
      composites.push({
        input: arenaPng,
        left: Math.max(24, WIDTH - 24 - w),
        top: Math.round(136 + (136 - h) / 2),
      });
    }

    const cardPositions = [24, 370];
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const pat = pair[sIdx];
      let patPng = null;
      if (pat?.logo_url) {
        const rawPat = await fetchImageCached(pat.logo_url);
        if (rawPat) {
          patPng = await resizeContainPng(rawPat, 286, 136);
        }
      }

      if (patPng) {
        const meta = await sharp(patPng).metadata();
        const w = meta.width || 140;
        const h = meta.height || 80;
        composites.push({
          input: patPng,
          left: Math.round(cardPositions[sIdx] + (326 - w) / 2),
          top: Math.round(975 + (172 - h) / 2),
        });
        resolvedPair.push({ ...pat, hasLogo: true });
      } else {
        resolvedPair.push(pat ? { ...pat, hasLogo: false } : null);
      }
    }

    const baseSvg = buildBaseSvg({
      arenaNome,
      hasArenaLogo: Boolean(arenaPng),
      pairSponsors: resolvedPair,
    });

    const outPath = path.join(workDir, `overlay_${pIdx}.png`);
    await sharp(baseSvg).composite(composites).png().toFile(outPath);
    overlayPaths.push(outPath);
  }

  return overlayPaths;
}
