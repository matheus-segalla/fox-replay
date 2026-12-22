export const OVERLAY_LAYOUT_VERSION = '2026-brand-frame-v4';
export const DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION = '2026-wordmark-v1';

export const SPONSOR_SLOTS_PER_SIDE = 2;
export const ROTATE_INTERVAL_SEC = 5;
export const CROSSFADE_MS = 350;
export const CROSSFADE_SEC = 0.3;
export const FOX_WORDMARK_OPACITY = 0.95;
export const FOX_WORDMARK_ASPECT_RATIO = 950 / 462;

/**
 * Normaliza a lista de patrocinadores ativos sem cortar em 4 slots,
 * preservando a ordem cadastrada na arena.
 */
export function normalizeSponsors(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((p) => {
      if (!p || p.ativo === false) return false;
      const nome = typeof p.nome === 'string' ? p.nome.trim() : '';
      const logoUrl = typeof p.logo_url === 'string' ? p.logo_url.trim() : '';
      return Boolean(logoUrl || nome);
    })
    .map((p) => ({
      nome: typeof p.nome === 'string' ? p.nome.trim() : '',
      logo_url: typeof p.logo_url === 'string' ? p.logo_url.trim() : '',
    }));
}

/**
 * Gera assinatura canônica dos patrocinadores ativos para invalidação de cache/versão.
 */
export function sponsorsSignature(rawList) {
  return JSON.stringify(normalizeSponsors(rawList));
}

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Calcula os ciclos simétricos de exibição dos patrocinadores na base do vídeo:
 * - 0: apenas Arena centralizada
 * - 1: par centralizado harmônico (Arena | divisor | P1)
 * - 2: fixo simétrico (P1 | Arena | P2)
 * - 3: revezamento simétrico (P1|P2, P2|P3, P3|P1)
 * - 4 (com slotsPerSide=2): fixo simétrico ([P1,P2] | Arena | [P3,P4])
 * - 5+: blocos circulares simétricos garantindo que todos apareçam
 */
export function getSponsorCycles(rawSponsors, slotsPerSide = SPONSOR_SLOTS_PER_SIDE) {
  const sponsors = normalizeSponsors(rawSponsors);
  const safeSlots = Math.max(1, Number(slotsPerSide) || SPONSOR_SLOTS_PER_SIDE);
  const n = sponsors.length;

  if (n === 0) {
    return {
      mode: 'none',
      slotsPerSide: safeSlots,
      cycles: [{ left: [], right: [] }],
    };
  }

  if (n === 1) {
    return {
      mode: 'single_balanced',
      slotsPerSide: safeSlots,
      cycles: [{ left: [], right: [sponsors[0]] }],
    };
  }

  if (n === 2) {
    return {
      mode: 'static',
      slotsPerSide: safeSlots,
      cycles: [{ left: [sponsors[0]], right: [sponsors[1]] }],
    };
  }

  if (n === 3) {
    return {
      mode: 'rotate',
      slotsPerSide: safeSlots,
      cycles: [
        { left: [sponsors[0]], right: [sponsors[1]] },
        { left: [sponsors[1]], right: [sponsors[2]] },
        { left: [sponsors[2]], right: [sponsors[0]] },
      ],
    };
  }

  const maxPerCycle = safeSlots * 2;
  if (n <= maxPerCycle && n % 2 === 0) {
    const half = n / 2;
    return {
      mode: 'static',
      slotsPerSide: safeSlots,
      cycles: [
        {
          left: sponsors.slice(0, half),
          right: sponsors.slice(half, n),
        },
      ],
    };
  }

  // Para 5+ (ou 4 quando slotsPerSide = 1): blocos circulares simétricos
  const perCycle = n < maxPerCycle ? 2 * Math.floor(n / 2) : maxPerCycle;
  const half = Math.max(1, perCycle / 2);
  const cycleCount = Math.max(1, n / gcd(n, perCycle));
  const cycles = [];

  for (let c = 0; c < cycleCount; c++) {
    const start = (c * perCycle) % n;
    const left = [];
    const right = [];
    for (let i = 0; i < half; i++) {
      left.push(sponsors[(start + i) % n]);
    }
    for (let i = 0; i < half; i++) {
      right.push(sponsors[(start + half + i) % n]);
    }
    cycles.push({ left, right });
  }

  return {
    mode: cycles.length > 1 ? 'rotate' : 'static',
    slotsPerSide: safeSlots,
    cycles,
  };
}

export function getCycleIndexAtTime(
  currentTimeSec,
  cycleCount,
  rotateIntervalSec = ROTATE_INTERVAL_SEC
) {
  if (!Number.isFinite(cycleCount) || cycleCount <= 1) return 0;
  const safeTime = Math.max(0, Number(currentTimeSec) || 0);
  const interval = Math.max(1, Number(rotateIntervalSec) || ROTATE_INTERVAL_SEC);
  return Math.floor(safeTime / interval) % cycleCount;
}

/**
 * Calcula a geometria exata (em px e em %) para vídeo vertical 9:16 ou horizontal 16:9.
 * Fonte única compartilhada entre `video-worker` (Sharp/FFmpeg) e `<VideoBrandOverlay />` (HTML/CSS).
 */
export function computeOverlayGeometry(
  width,
  height,
  { slotsPerSide = SPONSOR_SLOTS_PER_SIDE } = {}
) {
  const w = Math.max(1, Math.round(Number(width) || 1080));
  const h = Math.max(1, Math.round(Number(height) || 1920));
  const isLandscape = w > h;
  const safeSlots = Math.max(1, Number(slotsPerSide) || SPONSOR_SLOTS_PER_SIDE);

  const topVignetteHeight = isLandscape ? Math.round(h * 0.16) : Math.round(h * 0.14);
  const foxTop = isLandscape ? Math.round(h * 0.032) : Math.round(h * 0.03);
  const foxMaxHeight = isLandscape ? Math.round(h * 0.0665) : Math.round(h * 0.0504);
  const foxMaxWidth = isLandscape
    ? Math.min(Math.round(w * 0.119), Math.round(foxMaxHeight * FOX_WORDMARK_ASPECT_RATIO))
    : Math.round(w * 0.175);

  const bottomBandTop = isLandscape ? Math.round(h * 0.76) : Math.round(h * 0.78);
  const bottomBandHeight = h - bottomBandTop;

  const paddingX = Math.round(w * 0.035);
  const paddingBottom = isLandscape ? Math.round(h * 0.03) : Math.round(h * 0.025);

  const arenaMaxWidth = isLandscape ? Math.round(w * 0.16) : Math.round(w * 0.22);
  const arenaMaxHeight = isLandscape ? Math.round(h * 0.11) : Math.round(h * 0.078);

  const footerRowHeight = arenaMaxHeight;
  const footerRowTop = h - paddingBottom - footerRowHeight;
  const footerCenterY = Math.round(footerRowTop + footerRowHeight / 2);

  const sponsorGap = isLandscape ? Math.round(w * 0.01) : Math.round(w * 0.013);
  const arenaGap = isLandscape ? Math.round(w * 0.02) : Math.round(w * 0.024);

  const sponsorLogoMaxHeight = isLandscape ? Math.round(h * 0.044) : Math.round(h * 0.025);
  const sponsorPadX = isLandscape ? Math.round(w * 0.01) : Math.round(w * 0.012);
  const sponsorPadY = isLandscape ? Math.round(h * 0.011) : Math.round(h * 0.006);
  const sponsorBoxHeight = sponsorLogoMaxHeight + sponsorPadY * 2;
  const sponsorRadius = Math.max(4, Math.round(Math.min(w, h) * 0.011));

  const sideAreaWidth = Math.max(
    40,
    Math.floor((w - 2 * paddingX - arenaMaxWidth - 2 * arenaGap) / 2)
  );

  const sponsorBoxMaxWidthForSlots = (countOnSide) => {
    const count = Math.max(1, Math.min(safeSlots, Number(countOnSide) || 1));
    if (count === 1) {
      return Math.min(Math.round(w * (isLandscape ? 0.18 : 0.24)), sideAreaWidth);
    }
    return Math.max(
      24,
      Math.floor((sideAreaWidth - sponsorGap * (count - 1)) / count)
    );
  };

  const singleBalancedDividerHeight = Math.round(sponsorBoxHeight * 0.72);
  const singleBalancedGap = arenaGap;

  const bandY = Math.max(0, footerRowTop - Math.round(h * 0.005));
  const bandHeight = Math.min(h - bandY, footerRowHeight + Math.round(h * 0.01));

  const pct = (val, base) => Number(((val / base) * 100).toFixed(4));

  return {
    width: w,
    height: h,
    isLandscape,
    foxOpacity: FOX_WORDMARK_OPACITY,
    topVignetteHeight,
    foxTop,
    foxMaxWidth,
    foxMaxHeight,
    bottomBandTop,
    bottomBandHeight,
    paddingX,
    paddingBottom,
    arenaMaxWidth,
    arenaMaxHeight,
    footerRowHeight,
    footerRowTop,
    footerCenterY,
    sponsorGap,
    arenaGap,
    sponsorLogoMaxHeight,
    sponsorPadX,
    sponsorPadY,
    sponsorBoxHeight,
    sponsorRadius,
    sideAreaWidth,
    sponsorBoxMaxWidthForSlots,
    singleBalancedDividerHeight,
    singleBalancedGap,
    sponsorBandY: bandY,
    sponsorBandHeight: bandHeight,
    pct: {
      topVignetteHeight: pct(topVignetteHeight, h),
      foxTop: pct(foxTop, h),
      foxMaxWidth: pct(foxMaxWidth, w),
      foxMaxHeight: pct(foxMaxHeight, h),
      bottomBandTop: pct(bottomBandTop, h),
      bottomBandHeight: pct(bottomBandHeight, h),
      paddingX: pct(paddingX, w),
      paddingBottom: pct(paddingBottom, h),
      arenaMaxWidth: pct(arenaMaxWidth, w),
      arenaMaxHeight: pct(arenaMaxHeight, h),
      footerRowHeight: pct(footerRowHeight, h),
      sponsorGap: pct(sponsorGap, w),
      arenaGap: pct(arenaGap, w),
      sponsorBoxHeight: pct(sponsorBoxHeight, h),
      sponsorLogoMaxHeight: pct(sponsorLogoMaxHeight, h),
      sideAreaWidth: pct(sideAreaWidth, w),
    },
  };
}
