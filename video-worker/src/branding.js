import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { log } from './logger.js';
import { pruneCacheDir } from './cacheUtils.js';
import {
  OVERLAY_LAYOUT_VERSION,
  DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  SPONSOR_SLOTS_PER_SIDE,
  ROTATE_INTERVAL_SEC,
  CROSSFADE_SEC,
  FOX_WORDMARK_OPACITY,
  normalizeSponsors,
  getSponsorCycles,
  computeOverlayGeometry,
} from './overlayLayout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FOX_LOGO_PATH = path.resolve(__dirname, '../assets/fox-replay-wordmark.png');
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
        width: Math.max(1, Math.round(maxWidth)),
        height: Math.max(1, Math.round(maxHeight)),
        fit: 'inside',
        withoutEnlargement: false,
      })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

async function applyOpacityToPng(pngBuffer, opacity) {
  if (!pngBuffer || opacity >= 0.999) return pngBuffer;
  const clamped = Math.max(0, Math.min(1, opacity));
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let i = 3; i < data.length; i += 4) {
    data[i] = Math.round(data[i] * clamped);
  }

  return sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

function buildArenaFallbackSvg(arenaNome, geom) {
  const safeArena = escapeXml((arenaNome || 'Arena Parceira').toUpperCase().slice(0, 26));
  const fontSize = Math.max(14, Math.round(geom.arenaMaxHeight * 0.2));
  const pillW = Math.min(
    geom.arenaMaxWidth,
    Math.max(Math.round(geom.arenaMaxWidth * 0.68), Math.round(safeArena.length * fontSize * 0.64 + 36))
  );
  const pillH = Math.min(geom.arenaMaxHeight, Math.round(geom.arenaMaxHeight * 0.56));
  const rx = Math.max(8, Math.round(pillH * 0.22));
  const textY = Math.round(pillH / 2 + fontSize * 0.35);

  return Buffer.from(`
    <svg width="${pillW}" height="${pillH}" viewBox="0 0 ${pillW} ${pillH}" xmlns="http://www.w3.org/2000/svg">
      <rect x="1.5" y="1.5" width="${pillW - 3}" height="${pillH - 3}" rx="${rx}" fill="#12141A" fill-opacity="0.82" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="2" />
      <text x="${Math.round(pillW / 2)}" y="${textY}" text-anchor="middle" fill="#FFFFFF" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="900">${safeArena}</text>
    </svg>
  `);
}

async function renderSponsorCapsule(sponsor, maxBoxWidth, geom, rawLogoBuffer) {
  const boxH = geom.sponsorBoxHeight;
  const maxLogoW = Math.max(16, maxBoxWidth - geom.sponsorPadX * 2);
  const maxLogoH = geom.sponsorLogoMaxHeight;

  let resizedLogo = null;
  let logoW = 0;
  let logoH = 0;

  if (rawLogoBuffer) {
    resizedLogo = await resizeInsidePng(rawLogoBuffer, maxLogoW, maxLogoH);
    if (resizedLogo) {
      const meta = await sharp(resizedLogo).metadata().catch(() => null);
      logoW = meta?.width || 0;
      logoH = meta?.height || 0;
    }
  }

  if (resizedLogo && logoW > 0 && logoH > 0) {
    const boxW = Math.min(
      maxBoxWidth,
      Math.max(Math.round(boxH * 1.15), logoW + geom.sponsorPadX * 2)
    );
    const rx = geom.sponsorRadius;
    const capsuleSvg = Buffer.from(`
      <svg width="${boxW}" height="${boxH}" viewBox="0 0 ${boxW} ${boxH}" xmlns="http://www.w3.org/2000/svg">
        <rect x="1" y="1" width="${boxW - 2}" height="${boxH - 2}" rx="${rx}" fill="#12141A" fill-opacity="0.75" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1.5" />
      </svg>
    `);
    const buffer = await sharp(capsuleSvg)
      .composite([
        {
          input: resizedLogo,
          left: Math.round((boxW - logoW) / 2),
          top: Math.round((boxH - logoH) / 2),
        },
      ])
      .png()
      .toBuffer();

    return { buffer, width: boxW, height: boxH };
  }

  const label = escapeXml((sponsor?.nome || 'PATROCINADOR').toUpperCase().slice(0, 18));
  const fontSize = Math.max(11, Math.round(geom.sponsorLogoMaxHeight * 0.42));
  const boxW = Math.min(
    maxBoxWidth,
    Math.max(Math.round(boxH * 1.4), Math.round(label.length * fontSize * 0.62 + geom.sponsorPadX * 2))
  );
  const rx = geom.sponsorRadius;
  const textY = Math.round(boxH / 2 + fontSize * 0.35);

  const textSvg = Buffer.from(`
    <svg width="${boxW}" height="${boxH}" viewBox="0 0 ${boxW} ${boxH}" xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="${boxW - 2}" height="${boxH - 2}" rx="${rx}" fill="#12141A" fill-opacity="0.78" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1.5" />
      <text x="${Math.round(boxW / 2)}" y="${textY}" text-anchor="middle" fill="#ECF0F5" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800">${label}</text>
    </svg>
  `);
  const buffer = await sharp(textSvg).png().toBuffer();
  return { buffer, width: boxW, height: boxH };
}

function buildBackdropSvg(geom, dividerSpec = null) {
  const { width, height, topVignetteHeight, bottomBandTop, bottomBandHeight } = geom;
  const dividerSvg = dividerSpec
    ? `<rect x="${dividerSpec.x}" y="${dividerSpec.y}" width="2" height="${dividerSpec.height}" rx="1" fill="#FFFFFF" fill-opacity="0.22" />`
    : '';

  return Buffer.from(`
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="topVignette" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.45" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="bottomBand" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#08090C" stop-opacity="0" />
          <stop offset="30%" stop-color="#08090C" stop-opacity="0.72" />
          <stop offset="56%" stop-color="#08090C" stop-opacity="0.90" />
          <stop offset="100%" stop-color="#08090C" stop-opacity="0.96" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${width}" height="${topVignetteHeight}" fill="url(#topVignette)" />
      <rect x="0" y="${bottomBandTop}" width="${width}" height="${bottomBandHeight}" fill="url(#bottomBand)" />
      ${dividerSvg}
    </svg>
  `);
}

function buildTransparentBandSvg(width, height) {
  return Buffer.from(
    `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"></svg>`
  );
}

async function writePngAtomic(filePath, sharpPipeline) {
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await sharpPipeline.png().toFile(tmpPath);
    const tmpStat = await fs.stat(tmpPath);
    if (tmpStat.size <= 100) {
      throw new Error(`Overlay PNG gerado inválido (${tmpStat.size} bytes).`);
    }
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function isCacheFresh(filePath, maxAgeMs = 3600_000) {
  try {
    const stat = await fs.stat(filePath);
    return stat.size > 100 && Date.now() - stat.mtimeMs < maxAgeMs;
  } catch {
    return false;
  }
}

/**
 * Gera os overlays PNG transparentes nas dimensões alvo (padrão 1080x1920):
 * - Topo: vinheta sutil + Wordmark oficial Fox Replay centralizada (95% opacidade)
 * - Rodapé: faixa escura degradê + Arena ao centro + Patrocinadores nas laterais
 * - Casos 0, 1, 2 e 4: 1 PNG estático completo
 * - Casos 3 e 5+: 1 PNG base (Fox + Arena) + K PNGs leves de faixa de patrocinadores para revezamento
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
    slotsPerSide = SPONSOR_SLOTS_PER_SIDE,
    rotateIntervalSec = ROTATE_INTERVAL_SEC,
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
  const patrocinadores = normalizeSponsors(brandingSnapshot?.patrocinadores);
  const cycleInfo = getSponsorCycles(patrocinadores, slotsPerSide);
  const geom = computeOverlayGeometry(targetWidth, targetHeight, { slotsPerSide });

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const canonicalKey = JSON.stringify({
    arenaId: arenaId ?? brandingSnapshot?.arena_id ?? null,
    quadraId: quadraId ?? brandingSnapshot?.quadra_id ?? null,
    width: targetWidth,
    height: targetHeight,
    arenaNome,
    arenaLogoUrl: arenaLogoUrl || null,
    foxLogoUrl,
    foxLogoAssetVersion: DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
    overlayLayoutVersion: OVERLAY_LAYOUT_VERSION,
    slotsPerSide,
    patrocinadores,
  });
  const overlayHash = crypto.createHash('sha256').update(canonicalKey).digest('hex');

  const baseOverlayPath = path.join(CACHE_DIR, `overlay_base_${overlayHash}.png`);
  const cyclePaths =
    cycleInfo.mode === 'rotate'
      ? cycleInfo.cycles.map((_, idx) =>
          path.join(CACHE_DIR, `overlay_cycle_${overlayHash}_${idx}.png`)
        )
      : [];

  const allPaths = [baseOverlayPath, ...cyclePaths];
  const freshChecks = await Promise.all(allPaths.map((p) => isCacheFresh(p)));
  if (freshChecks.every(Boolean)) {
    onCacheStatus?.(true);
    return {
      mode: cycleInfo.mode === 'rotate' ? 'rotate' : 'static',
      baseOverlayPath,
      cyclePaths,
      sponsorBandY: geom.sponsorBandY,
      sponsorBandHeight: geom.sponsorBandHeight,
      rotateIntervalSec,
      crossfadeSec: CROSSFADE_SEC,
      cycles: cycleInfo.cycles,
    };
  }

  onCacheStatus?.(false);

  // 1. Wordmark Fox Replay (ou logo customizada do NOC) centralizada no topo
  const foxRaw =
    (foxLogoUrl ? await fetchImageCached(foxLogoUrl) : null) ||
    (await fs.readFile(FOX_LOGO_PATH).catch(() => null));
  const foxResized = foxRaw
    ? await resizeInsidePng(foxRaw, geom.foxMaxWidth, geom.foxMaxHeight)
    : null;
  const foxPng = foxResized
    ? await applyOpacityToPng(foxResized, FOX_WORDMARK_OPACITY)
    : null;

  // 2. Logo da Arena (ou pill fallback)
  const arenaRaw = await fetchImageCached(arenaLogoUrl);
  let arenaPng = arenaRaw
    ? await resizeInsidePng(arenaRaw, geom.arenaMaxWidth, geom.arenaMaxHeight)
    : null;
  if (!arenaPng) {
    arenaPng = await sharp(buildArenaFallbackSvg(arenaNome, geom)).png().toBuffer();
  }
  const arenaMeta = await sharp(arenaPng).metadata();
  const arenaW = arenaMeta.width || geom.arenaMaxWidth;
  const arenaH = arenaMeta.height || geom.arenaMaxHeight;

  // 3. Baixa e renderiza cache por patrocinador único
  const uniqueSponsorUrlMap = new Map();
  for (const sp of patrocinadores) {
    if (sp.logo_url && !uniqueSponsorUrlMap.has(sp.logo_url)) {
      uniqueSponsorUrlMap.set(sp.logo_url, null);
    }
  }
  await Promise.all(
    Array.from(uniqueSponsorUrlMap.keys()).map(async (url) => {
      const buf = await fetchImageCached(url);
      uniqueSponsorUrlMap.set(url, buf);
    })
  );

  const baseComposites = [];
  if (foxPng) {
    const foxMeta = await sharp(foxPng).metadata();
    const foxW = foxMeta.width || geom.foxMaxWidth;
    baseComposites.push({
      input: foxPng,
      left: Math.round((targetWidth - foxW) / 2),
      top: geom.foxTop,
    });
  }

  let dividerSpec = null;

  if (cycleInfo.mode === 'single_balanced') {
    const sp = cycleInfo.cycles[0].right[0];
    const maxBoxW = geom.sponsorBoxMaxWidthForSlots(1);
    const spBox = await renderSponsorCapsule(
      sp,
      maxBoxW,
      geom,
      sp.logo_url ? uniqueSponsorUrlMap.get(sp.logo_url) : null
    );
    const totalW = arenaW + geom.singleBalancedGap + spBox.width;
    const groupLeft = Math.round((targetWidth - totalW) / 2);

    baseComposites.push({
      input: arenaPng,
      left: groupLeft,
      top: Math.round(geom.footerCenterY - arenaH / 2),
    });
    baseComposites.push({
      input: spBox.buffer,
      left: groupLeft + arenaW + geom.singleBalancedGap,
      top: Math.round(geom.footerCenterY - spBox.height / 2),
    });
    dividerSpec = {
      x: groupLeft + arenaW + Math.round(geom.singleBalancedGap / 2) - 1,
      y: Math.round(geom.footerCenterY - geom.singleBalancedDividerHeight / 2),
      height: geom.singleBalancedDividerHeight,
    };
  } else {
    const arenaLeft = Math.round((targetWidth - arenaW) / 2);
    const arenaTop = Math.round(geom.footerCenterY - arenaH / 2);
    baseComposites.push({
      input: arenaPng,
      left: arenaLeft,
      top: arenaTop,
    });

    if (cycleInfo.mode === 'static') {
      const cycle = cycleInfo.cycles[0];
      const leftCapsules = await Promise.all(
        cycle.left.map((sp) =>
          renderSponsorCapsule(
            sp,
            geom.sponsorBoxMaxWidthForSlots(cycle.left.length),
            geom,
            sp.logo_url ? uniqueSponsorUrlMap.get(sp.logo_url) : null
          )
        )
      );
      const rightCapsules = await Promise.all(
        cycle.right.map((sp) =>
          renderSponsorCapsule(
            sp,
            geom.sponsorBoxMaxWidthForSlots(cycle.right.length),
            geom,
            sp.logo_url ? uniqueSponsorUrlMap.get(sp.logo_url) : null
          )
        )
      );

      let cursorRightEdge = arenaLeft - geom.arenaGap;
      for (let i = leftCapsules.length - 1; i >= 0; i--) {
        const cap = leftCapsules[i];
        const leftPos = Math.max(geom.paddingX, cursorRightEdge - cap.width);
        baseComposites.push({
          input: cap.buffer,
          left: leftPos,
          top: Math.round(geom.footerCenterY - cap.height / 2),
        });
        cursorRightEdge = leftPos - geom.sponsorGap;
      }

      let cursorLeftEdge = arenaLeft + arenaW + geom.arenaGap;
      for (const cap of rightCapsules) {
        const maxAllowedRight = targetWidth - geom.paddingX;
        const leftPos = Math.min(cursorLeftEdge, maxAllowedRight - cap.width);
        baseComposites.push({
          input: cap.buffer,
          left: Math.max(0, leftPos),
          top: Math.round(geom.footerCenterY - cap.height / 2),
        });
        cursorLeftEdge = leftPos + cap.width + geom.sponsorGap;
      }
    }
  }

  const backdropSvg = buildBackdropSvg(geom, dividerSpec);
  await writePngAtomic(baseOverlayPath, sharp(backdropSvg).composite(baseComposites));

  if (cycleInfo.mode === 'rotate') {
    const arenaLeft = Math.round((targetWidth - arenaW) / 2);
    const bandY = geom.sponsorBandY;
    const bandH = geom.sponsorBandHeight;

    await Promise.all(
      cycleInfo.cycles.map(async (cycle, idx) => {
        const cycleComposites = [];
        const leftCapsules = await Promise.all(
          cycle.left.map((sp) =>
            renderSponsorCapsule(
              sp,
              geom.sponsorBoxMaxWidthForSlots(cycle.left.length),
              geom,
              sp.logo_url ? uniqueSponsorUrlMap.get(sp.logo_url) : null
            )
          )
        );
        const rightCapsules = await Promise.all(
          cycle.right.map((sp) =>
            renderSponsorCapsule(
              sp,
              geom.sponsorBoxMaxWidthForSlots(cycle.right.length),
              geom,
              sp.logo_url ? uniqueSponsorUrlMap.get(sp.logo_url) : null
            )
          )
        );

        let cursorRightEdge = arenaLeft - geom.arenaGap;
        for (let i = leftCapsules.length - 1; i >= 0; i--) {
          const cap = leftCapsules[i];
          const leftPos = Math.max(geom.paddingX, cursorRightEdge - cap.width);
          cycleComposites.push({
            input: cap.buffer,
            left: leftPos,
            top: Math.max(0, Math.round(geom.footerCenterY - bandY - cap.height / 2)),
          });
          cursorRightEdge = leftPos - geom.sponsorGap;
        }

        let cursorLeftEdge = arenaLeft + arenaW + geom.arenaGap;
        for (const cap of rightCapsules) {
          const maxAllowedRight = targetWidth - geom.paddingX;
          const leftPos = Math.min(cursorLeftEdge, maxAllowedRight - cap.width);
          cycleComposites.push({
            input: cap.buffer,
            left: Math.max(0, leftPos),
            top: Math.max(0, Math.round(geom.footerCenterY - bandY - cap.height / 2)),
          });
          cursorLeftEdge = leftPos + cap.width + geom.sponsorGap;
        }

        const bandSvg = buildTransparentBandSvg(targetWidth, bandH);
        await writePngAtomic(
          cyclePaths[idx],
          sharp(bandSvg).composite(cycleComposites)
        );
      })
    );
  }

  await pruneCacheDir(CACHE_DIR, {
    maxBytes: 100 * 1024 * 1024,
    maxFiles: 200,
    maxAgeMs: 24 * 3600_000,
  });

  return {
    mode: cycleInfo.mode === 'rotate' ? 'rotate' : 'static',
    baseOverlayPath,
    cyclePaths,
    sponsorBandY: geom.sponsorBandY,
    sponsorBandHeight: geom.sponsorBandHeight,
    rotateIntervalSec,
    crossfadeSec: CROSSFADE_SEC,
    cycles: cycleInfo.cycles,
  };
}
