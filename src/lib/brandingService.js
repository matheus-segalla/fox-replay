import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isR2Configured, putR2ObjectBuffer } from './r2Storage';

const WIDTH = 1080;
const HEIGHT = 1920;
const FOX_LOGO_PATH = path.join(process.cwd(), 'public', 'images', 'logo-fox-escudo.png');
export const DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION = '2026-shield-v4';
export const OVERLAY_LAYOUT_VERSION = '2026-align-v2';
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
  const patrocinadores = Array.isArray(arena?.patrocinadores)
    ? arena.patrocinadores
        .filter((p) => p && p.ativo !== false && (p.logo_url || p.nome))
        .map((p) => ({ nome: p.nome || '', logo_url: p.logo_url || null }))
    : [];

  const normalizedFoxLogoUrl =
    typeof foxLogoUrl === 'string' && foxLogoUrl.trim() ? foxLogoUrl.trim() : null;

  return {
    layout: 'vertical_9_16',
    overlay_layout_version: OVERLAY_LAYOUT_VERSION,
    resolution: { width: WIDTH, height: HEIGHT },
    fox_logo: {
      enabled: true,
      url: normalizedFoxLogoUrl,
      asset_version: DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
      top_pct: 11.5,
      left_px: 36,
      top_px: 220,
      size_px: 132,
      opacity: 1,
    },
    arena_logo: {
      name: arena?.nome || 'Arena Parceira',
      url: arena?.logo_video_url || arena?.logo_url || null,
      top_pct: 11.5,
      right_px: 36,
      top_px: 220,
      max_width_px: 390,
      max_height_px: 176,
      opacity: 1,
    },
    sponsors: patrocinadores,
    show_sponsors: false,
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

export async function generateOverlayPng1080x1920(config) {
  const foxCustomUrl = config?.fox_logo?.url || null;
  const foxRaw =
    (foxCustomUrl ? await fetchImageBuffer(foxCustomUrl) : null) ||
    (await fs.readFile(FOX_LOGO_PATH).catch(() => null));
  const foxSize = config?.fox_logo?.size_px || 132;
  const foxPng = foxRaw ? await resizeInsidePng(foxRaw, foxSize, foxSize) : null;

  const arenaUrl = config?.arena_logo?.url || null;
  const arenaMaxW = config?.arena_logo?.max_width_px || 390;
  const arenaMaxH = config?.arena_logo?.max_height_px || 176;
  const arenaRaw = await fetchImageBuffer(arenaUrl);
  const arenaPng = arenaRaw ? await resizeInsidePng(arenaRaw, arenaMaxW, arenaMaxH) : null;

  const composites = [];
  if (foxPng) {
    const foxMeta = await sharp(foxPng).metadata();
    const foxH = foxMeta.height || foxSize;
    const foxTop = config?.fox_logo?.top_px ?? 220;
    composites.push({
      input: foxPng,
      left: config?.fox_logo?.left_px ?? 36,
      top: Math.round(foxTop + (192 - foxH) / 2),
    });
  }

  if (arenaPng) {
    const meta = await sharp(arenaPng).metadata();
    const w = meta.width || 180;
    const h = meta.height || 176;
    const arenaTop = config?.arena_logo?.top_px ?? 220;
    composites.push({
      input: arenaPng,
      left: Math.max(36, WIDTH - (config?.arena_logo?.right_px ?? 36) - w),
      top: Math.round(arenaTop + (192 - h) / 2),
    });
  }

  const safeArena = escapeXml(
    String(config?.arena_logo?.name || 'Arena Parceira').toUpperCase().slice(0, 26)
  );
  const arenaPill = arenaPng
    ? ''
    : `
      <rect x="644" y="256" width="400" height="108" rx="26" fill="#000000" fill-opacity="0.65" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3" />
      <text x="844" y="321" text-anchor="middle" fill="#ffffff" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="900">${safeArena}</text>
    `;

  const baseSvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      ${arenaPill}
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
}
