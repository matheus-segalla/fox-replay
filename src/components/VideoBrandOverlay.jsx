/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useMemo } from 'react';
import {
  DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  SPONSOR_SLOTS_PER_SIDE,
  ROTATE_INTERVAL_SEC,
  CROSSFADE_MS,
  FOX_WORDMARK_OPACITY,
  normalizeSponsors,
  getSponsorCycles,
  getCycleIndexAtTime,
  computeOverlayGeometry,
} from '@/lib/videoOverlayLayout';

const DEFAULT_FOX_WORDMARK_SRC = `/brand/fox-replay-wordmark.svg?v=${DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION}`;

function SponsorCapsule({ sponsor, maxBoxWidthPct, geom, compact = false }) {
  const paddingXStyle = compact ? '4px' : 'clamp(5px, 1.1vw, 10px)';
  const paddingYStyle = compact ? '2px' : 'clamp(3px, 0.55vw, 6px)';

  return (
    <div
      style={{
        maxWidth: `${maxBoxWidthPct}%`,
        height: `${(geom.sponsorBoxHeight / geom.footerRowHeight) * 100}%`,
        paddingLeft: paddingXStyle,
        paddingRight: paddingXStyle,
        paddingTop: paddingYStyle,
        paddingBottom: paddingYStyle,
      }}
      className="bg-[#12141A]/75 border border-white/10 rounded-lg flex items-center justify-center shrink-0 overflow-hidden shadow-xs"
    >
      {sponsor.logo_url ? (
        <img
          src={sponsor.logo_url}
          alt={sponsor.nome || 'Patrocinador'}
          className="max-h-full max-w-full w-auto h-full object-contain select-none"
        />
      ) : (
        <span
          className={`${
            compact ? 'text-[6px]' : 'text-[9px] sm:text-[10px]'
          } font-extrabold uppercase tracking-wide text-[#ECF0F5] truncate`}
        >
          {sponsor.nome}
        </span>
      )}
    </div>
  );
}

function ArenaBrand({ arenaName, arenaLogoUrl, maxWidthPct, compact = false }) {
  if (arenaLogoUrl) {
    return (
      <div
        style={{ maxWidth: `${maxWidthPct}%` }}
        className="h-full flex items-center justify-center shrink-0"
      >
        <img
          src={arenaLogoUrl}
          alt={arenaName || 'Arena'}
          className="max-h-full max-w-full w-auto h-full object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.85)] select-none"
        />
      </div>
    );
  }

  return (
    <div
      style={{ maxWidth: `${maxWidthPct}%` }}
      className="h-full flex items-center justify-center shrink-0"
    >
      <span
        className={`${
          compact ? 'text-[7px] px-2 py-1 rounded-md' : 'text-[10px] sm:text-xs px-3 py-1.5 rounded-xl'
        } font-black text-white uppercase tracking-wider bg-[#12141A]/80 border border-white/20 truncate block`}
      >
        {arenaName || 'Arena Parceira'}
      </span>
    </div>
  );
}

/**
 * Sobreposição visual oficial da Fox Replay para o player `/jogada` e mini-prévias.
 * Consome a mesma geometria e regra de revezamento do `video-worker` (single source of truth).
 */
export default function VideoBrandOverlay({
  foxLogoUrl = DEFAULT_FOX_WORDMARK_SRC,
  arenaName = 'Arena Parceira',
  arenaLogoUrl = null,
  sponsors = [],
  currentTime = 0,
  isLandscape = false,
  compact = false,
  rotateIntervalSec = ROTATE_INTERVAL_SEC,
  slotsPerSide = SPONSOR_SLOTS_PER_SIDE,
}) {
  const geom = useMemo(
    () =>
      computeOverlayGeometry(isLandscape ? 1920 : 1080, isLandscape ? 1080 : 1920, {
        slotsPerSide,
      }),
    [isLandscape, slotsPerSide]
  );

  const normalizedSponsors = useMemo(() => normalizeSponsors(sponsors), [sponsors]);
  const cycleInfo = useMemo(
    () => getSponsorCycles(normalizedSponsors, slotsPerSide),
    [normalizedSponsors, slotsPerSide]
  );

  const activeCycleIndex = getCycleIndexAtTime(
    currentTime,
    cycleInfo.cycles.length,
    rotateIntervalSec
  );

  const resolvedFoxSrc = foxLogoUrl || DEFAULT_FOX_WORDMARK_SRC;
  const arenaInRowMaxWidthPct =
    (geom.arenaMaxWidth / (geom.width - 2 * geom.paddingX)) * 100;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none select-none overflow-hidden z-10"
    >
      {/* Vinheta superior sutil */}
      <div
        style={{
          height: `${geom.pct.topVignetteHeight}%`,
          background:
            'linear-gradient(to bottom, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0) 100%)',
        }}
        className="absolute inset-x-0 top-0"
      />

      {/* Wordmark oficial Fox Replay centralizada no topo */}
      <div
        style={{
          top: `${geom.pct.foxTop}%`,
          width: `${geom.pct.foxMaxWidth}%`,
          height: `${geom.pct.foxMaxHeight}%`,
          opacity: FOX_WORDMARK_OPACITY,
        }}
        className="absolute left-1/2 -translate-x-1/2 flex items-start justify-center"
      >
        <img
          src={resolvedFoxSrc}
          alt="Fox Replay"
          className="max-w-full max-h-full w-auto h-auto object-contain drop-shadow-[0_3px_10px_rgba(0,0,0,0.7)]"
        />
      </div>

      {/* Degradê suave do rodapé */}
      <div
        style={{
          top: `${geom.pct.bottomBandTop}%`,
          height: `${geom.pct.bottomBandHeight}%`,
          background:
            'linear-gradient(to bottom, rgba(8, 9, 12, 0) 0%, rgba(8, 9, 12, 0.72) 30%, rgba(8, 9, 12, 0.90) 56%, rgba(8, 9, 12, 0.96) 100%)',
        }}
        className="absolute inset-x-0 bottom-0"
      />

      {/* Linha única de marca no rodapé: Patrocinadores | Arena | Patrocinadores */}
      <div
        style={{
          left: `${geom.pct.paddingX}%`,
          right: `${geom.pct.paddingX}%`,
          bottom: `${geom.pct.paddingBottom}%`,
          height: `${geom.pct.footerRowHeight}%`,
        }}
        className="absolute flex items-center justify-center"
      >
        {cycleInfo.mode === 'none' && (
          <ArenaBrand
            arenaName={arenaName}
            arenaLogoUrl={arenaLogoUrl}
            maxWidthPct={arenaInRowMaxWidthPct}
            compact={compact}
          />
        )}

        {cycleInfo.mode === 'single_balanced' && (
          <div
            style={{ gap: `${geom.pct.arenaGap}%` }}
            className="w-full h-full flex items-center justify-center"
          >
            <ArenaBrand
              arenaName={arenaName}
              arenaLogoUrl={arenaLogoUrl}
              maxWidthPct={arenaInRowMaxWidthPct}
              compact={compact}
            />
            <div
              style={{
                height: `${(geom.singleBalancedDividerHeight / geom.footerRowHeight) * 100}%`,
              }}
              className="w-px bg-white/20 shrink-0"
            />
            <SponsorCapsule
              sponsor={cycleInfo.cycles[0].right[0]}
              maxBoxWidthPct={
                (geom.sponsorBoxMaxWidthForSlots(1) / (geom.width - 2 * geom.paddingX)) * 100
              }
              geom={geom}
              compact={compact}
            />
          </div>
        )}

        {(cycleInfo.mode === 'static' || cycleInfo.mode === 'rotate') && (
          <div
            style={{ gap: `${geom.pct.arenaGap}%` }}
            className="w-full h-full flex items-center justify-center"
          >
            {/* Lado esquerdo */}
            <div className="flex-1 h-full relative min-w-0">
              {cycleInfo.cycles.map((cycle, cIdx) => {
                const isVisible = cIdx === activeCycleIndex;
                const boxMaxPct =
                  (geom.sponsorBoxMaxWidthForSlots(cycle.left.length) /
                    geom.sideAreaWidth) *
                  100;
                return (
                  <div
                    key={`left-cycle-${cIdx}`}
                    style={{
                      gap: `${(geom.sponsorGap / geom.sideAreaWidth) * 100}%`,
                      transitionDuration: `${CROSSFADE_MS}ms`,
                    }}
                    className={`absolute inset-0 flex items-center justify-end transition-opacity ease-in-out ${
                      isVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {cycle.left.map((sp, sIdx) => (
                      <SponsorCapsule
                        key={`l-${cIdx}-${sIdx}-${sp.nome}`}
                        sponsor={sp}
                        maxBoxWidthPct={boxMaxPct}
                        geom={geom}
                        compact={compact}
                      />
                    ))}
                  </div>
                );
              })}
            </div>

            {/* Centro: Logo da Arena */}
            <ArenaBrand
              arenaName={arenaName}
              arenaLogoUrl={arenaLogoUrl}
              maxWidthPct={arenaInRowMaxWidthPct}
              compact={compact}
            />

            {/* Lado direito */}
            <div className="flex-1 h-full relative min-w-0">
              {cycleInfo.cycles.map((cycle, cIdx) => {
                const isVisible = cIdx === activeCycleIndex;
                const boxMaxPct =
                  (geom.sponsorBoxMaxWidthForSlots(cycle.right.length) /
                    geom.sideAreaWidth) *
                  100;
                return (
                  <div
                    key={`right-cycle-${cIdx}`}
                    style={{
                      gap: `${(geom.sponsorGap / geom.sideAreaWidth) * 100}%`,
                      transitionDuration: `${CROSSFADE_MS}ms`,
                    }}
                    className={`absolute inset-0 flex items-center justify-start transition-opacity ease-in-out ${
                      isVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {cycle.right.map((sp, sIdx) => (
                      <SponsorCapsule
                        key={`r-${cIdx}-${sIdx}-${sp.nome}`}
                        sponsor={sp}
                        maxBoxWidthPct={boxMaxPct}
                        geom={geom}
                        compact={compact}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
