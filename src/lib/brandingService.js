import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isR2Configured, putR2ObjectBuffer } from './r2Storage';
import { cacheAcquireLock, cacheReleaseLock } from './redisCache';

import {
  OVERLAY_LAYOUT_VERSION,
  DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  SPONSOR_SLOTS_PER_SIDE,
  ROTATE_INTERVAL_SEC,
  FOX_WORDMARK_OPACITY,
  normalizeSponsors,
  getSponsorCycles,
  computeOverlayGeometry,
} from './videoOverlayLayout';

export { OVERLAY_LAYOUT_VERSION, DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION };

const WIDTH = 1080;
const HEIGHT = 1920;
const FOX_LOGO_PATH = path.join(process.cwd(), 'public', 'brand', 'fox-replay-wordmark.png');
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

export function buildArenaBrandingConfig(arena, { foxLogoUrl = null } = {}) {
  const patrocinadores = normalizeSponsors(arena?.patrocinadores);

  const normalizedFoxLogoUrl =
    typeof foxLogoUrl === 'string' && foxLogoUrl.trim() ? foxLogoUrl.trim() : null;

  const geom = computeOverlayGeometry(WIDTH, HEIGHT);

  return {
    layout: 'vertical_9_16',
    overlay_layout_version: OVERLAY_LAYOUT_VERSION,
    resolution: { width: WIDTH, height: HEIGHT },
    sponsor_slots_per_side: SPONSOR_SLOTS_PER_SIDE,
    rotate_interval_sec: ROTATE_INTERVAL_SEC,
    fox_logo: {
      enabled: true,
      url: normalizedFoxLogoUrl,
      asset_version: DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
      position: 'top_center',
      top_pct: geom.pct.foxTop,
      top_px: geom.foxTop,
      max_width_px: geom.foxMaxWidth,
      max_height_px: geom.foxMaxHeight,
      opacity: FOX_WORDMARK_OPACITY,
    },
    arena_logo: {
      name: arena?.nome || 'Arena Parceira',
      url: arena?.logo_video_url || arena?.logo_url || null,
      position: 'bottom_center',
      max_width_px: geom.arenaMaxWidth,
      max_height_px: geom.arenaMaxHeight,
      opacity: 1,
    },
    sponsors: patrocinadores,
    show_sponsors: patrocinadores.length > 0,
  };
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

  const supa = parseOriginSafe(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (
    supa &&
    target.origin === supa.origin &&
    target.pathname.startsWith(SUPABASE_MEDIA_PREFIX)
  ) {
    return true;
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

async function fetchImageBuffer(url) {
  if (!url || typeof url !== 'string') return null;
  if (!isAllowedBrandingImageUrl(url)) {
    console.warn('URL de imagem de branding bloqueada pela allowlist:', url);
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url.trim(), {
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
      console.warn('Content-Type de imagem de branding não permitido:', contentType);
      return null;
    }

    return await readResponseBufferWithLimit(res, MAX_IMAGE_BYTES);
  } catch {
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

export async function generateOverlayPng1080x1920(config) {
  const geom = computeOverlayGeometry(WIDTH, HEIGHT);
  const foxCustomUrl = config?.fox_logo?.url || null;
  const foxRaw =
    (foxCustomUrl ? await fetchImageBuffer(foxCustomUrl) : null) ||
    (await fs.readFile(FOX_LOGO_PATH).catch(() => null));
  const foxResized = foxRaw
    ? await resizeInsidePng(foxRaw, geom.foxMaxWidth, geom.foxMaxHeight)
    : null;
  const foxPng = foxResized
    ? await applyOpacityToPng(foxResized, config?.fox_logo?.opacity ?? FOX_WORDMARK_OPACITY)
    : null;

  const arenaUrl = config?.arena_logo?.url || null;
  const arenaRaw = await fetchImageBuffer(arenaUrl);
  let arenaPng = arenaRaw
    ? await resizeInsidePng(arenaRaw, geom.arenaMaxWidth, geom.arenaMaxHeight)
    : null;
  if (!arenaPng) {
    arenaPng = await sharp(buildArenaFallbackSvg(config?.arena_logo?.name, geom)).png().toBuffer();
  }
  const arenaMeta = await sharp(arenaPng).metadata();
  const arenaW = arenaMeta.width || geom.arenaMaxWidth;
  const arenaH = arenaMeta.height || geom.arenaMaxHeight;

  const sponsors = normalizeSponsors(config?.sponsors);
  const cycleInfo = getSponsorCycles(sponsors, SPONSOR_SLOTS_PER_SIDE);

  const composites = [];
  if (foxPng) {
    const foxMeta = await sharp(foxPng).metadata();
    const foxW = foxMeta.width || geom.foxMaxWidth;
    composites.push({
      input: foxPng,
      left: Math.round((WIDTH - foxW) / 2),
      top: geom.foxTop,
    });
  }

  let dividerSpec = null;

  if (cycleInfo.mode === 'single_balanced') {
    const sp = cycleInfo.cycles[0].right[0];
    const spRaw = sp.logo_url ? await fetchImageBuffer(sp.logo_url) : null;
    const spBox = await renderSponsorCapsule(sp, geom.sponsorBoxMaxWidthForSlots(1), geom, spRaw);
    const totalW = arenaW + geom.singleBalancedGap + spBox.width;
    const groupLeft = Math.round((WIDTH - totalW) / 2);

    composites.push({
      input: arenaPng,
      left: groupLeft,
      top: Math.round(geom.footerCenterY - arenaH / 2),
    });
    composites.push({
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
    const arenaLeft = Math.round((WIDTH - arenaW) / 2);
    composites.push({
      input: arenaPng,
      left: arenaLeft,
      top: Math.round(geom.footerCenterY - arenaH / 2),
    });

    if (cycleInfo.mode === 'static') {
      const cycle = cycleInfo.cycles[0];
      const leftCapsules = await Promise.all(
        cycle.left.map(async (sp) =>
          renderSponsorCapsule(
            sp,
            geom.sponsorBoxMaxWidthForSlots(cycle.left.length),
            geom,
            sp.logo_url ? await fetchImageBuffer(sp.logo_url) : null
          )
        )
      );
      const rightCapsules = await Promise.all(
        cycle.right.map(async (sp) =>
          renderSponsorCapsule(
            sp,
            geom.sponsorBoxMaxWidthForSlots(cycle.right.length),
            geom,
            sp.logo_url ? await fetchImageBuffer(sp.logo_url) : null
          )
        )
      );

      let cursorRightEdge = arenaLeft - geom.arenaGap;
      for (let i = leftCapsules.length - 1; i >= 0; i--) {
        const cap = leftCapsules[i];
        const leftPos = Math.max(geom.paddingX, cursorRightEdge - cap.width);
        composites.push({
          input: cap.buffer,
          left: leftPos,
          top: Math.round(geom.footerCenterY - cap.height / 2),
        });
        cursorRightEdge = leftPos - geom.sponsorGap;
      }

      let cursorLeftEdge = arenaLeft + arenaW + geom.arenaGap;
      for (const cap of rightCapsules) {
        const leftPos = Math.min(cursorLeftEdge, WIDTH - geom.paddingX - cap.width);
        composites.push({
          input: cap.buffer,
          left: Math.max(0, leftPos),
          top: Math.round(geom.footerCenterY - cap.height / 2),
        });
        cursorLeftEdge = leftPos + cap.width + geom.sponsorGap;
      }
    }
  }

  const dividerSvg = dividerSpec
    ? `<rect x="${dividerSpec.x}" y="${dividerSpec.y}" width="2" height="${dividerSpec.height}" rx="1" fill="#FFFFFF" fill-opacity="0.22" />`
    : '';

  const baseSvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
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
      <rect x="0" y="0" width="${WIDTH}" height="${geom.topVignetteHeight}" fill="url(#topVignette)" />
      <rect x="0" y="${geom.bottomBandTop}" width="${WIDTH}" height="${geom.bottomBandHeight}" fill="url(#bottomBand)" />
      ${dividerSvg}
    </svg>
  `);

  return sharp(baseSvg).composite(composites).png().toBuffer();
}

/**
 * Garante que exista uma versão imutável em `arena_branding_versions` com overlay PNG 1080x1920 no R2.
 * Reutiliza a versão existente se o config_hash não mudou.
 */
export async function ensureArenaBrandingVersion(
  supabaseAdmin,
  arena,
  { foxLogoUrl = null } = {}
) {
  if (!arena?.id) return null;

  const config = buildArenaBrandingConfig(arena, { foxLogoUrl });
  const configHash = crypto.createHash('sha256').update(JSON.stringify(config)).digest('hex');

  const { data: existente, error: errExist } = await supabaseAdmin
    .from('arena_branding_versions')
    .select('id, arena_id, version, config_hash, config, overlay_key, created_at')
    .eq('arena_id', arena.id)
    .eq('config_hash', configHash)
    .maybeSingle();

  // Tabela V6 ainda não aplicada no banco
  if (errExist && errExist.code === '42P01') {
    return null;
  }

  if (existente) {
    return existente;
  }

  const lockKey = `lock:branding:${arena.id}:${configHash.slice(0, 16)}`;
  const lock = await cacheAcquireLock(lockKey, 20);
  if (lock.ok && !lock.acquired) {
    for (const waitMs of [400, 800, 1200, 1600]) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      const { data: criadoPorOutro } = await supabaseAdmin
        .from('arena_branding_versions')
        .select('id, arena_id, version, config_hash, config, overlay_key, created_at')
        .eq('arena_id', arena.id)
        .eq('config_hash', configHash)
        .maybeSingle();
      if (criadoPorOutro) {
        return criadoPorOutro;
      }
    }
  }

  try {
    // Recheca após adquirir o lock (ou expirar espera) para evitar Sharp duplicado
    const { data: existenteAposLock } = await supabaseAdmin
      .from('arena_branding_versions')
      .select('id, arena_id, version, config_hash, config, overlay_key, created_at')
      .eq('arena_id', arena.id)
      .eq('config_hash', configHash)
      .maybeSingle();

    if (existenteAposLock) {
      return existenteAposLock;
    }

    const { data: ultima } = await supabaseAdmin
      .from('arena_branding_versions')
      .select('version')
      .eq('arena_id', arena.id)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextVersion = (ultima?.version || 0) + 1;
    const overlayKey = `overlays/${arena.id}/v${nextVersion}_${configHash.slice(0, 12)}.png`;

    if (isR2Configured()) {
      const pngBuffer = await generateOverlayPng1080x1920(config);
      await putR2ObjectBuffer(overlayKey, pngBuffer, 'image/png');
    }

    const { data: inserida, error: errIns } = await supabaseAdmin
      .from('arena_branding_versions')
      .insert([
        {
          arena_id: arena.id,
          version: nextVersion,
          config_hash: configHash,
          config,
          overlay_key: overlayKey,
        },
      ])
      .select('id, arena_id, version, config_hash, config, overlay_key, created_at')
      .single();

    if (errIns) {
      // Concorrência: outra requisição inseriu o mesmo config_hash simultaneamente
      if (errIns.code === '23505') {
        const { data: concorrente } = await supabaseAdmin
          .from('arena_branding_versions')
          .select('id, arena_id, version, config_hash, config, overlay_key, created_at')
          .eq('arena_id', arena.id)
          .eq('config_hash', configHash)
          .maybeSingle();
        return concorrente || null;
      }
      throw errIns;
    }

    return inserida;
  } finally {
    if (lock.acquired) {
      await cacheReleaseLock(lockKey, lock.token);
    }
  }
}
