'use client';

import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { useScrolled } from '@/hooks/useScrolled';

function IconArrowLeft({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

/**
 * Cabeçalho público retrátil com efeito glass no scroll para subpáginas.
 */
export default function SubPageHeader({
  backHref = null,
  backLabel = 'Voltar',
  onBack = null,
  left = null,
  right = null,
  layout = 'centered',
  maxWidthClass = 'max-w-5xl',
  disabled = false,
  hidden = false,
}) {
  const scrolled = useScrolled({
    enterAt: 36,
    exitAt: 16,
    disabled: disabled || hidden,
  });

  const backClassName =
    'min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs font-bold rounded-xl bg-[#18191C]/90 hover:bg-[#22242A] text-[#C4CCD8] hover:text-[#ECF0F5] border border-[#2D3139] inline-flex items-center justify-center gap-1.5 transition-all duration-200 motion-reduce:transition-none active:scale-[0.98] cursor-pointer';

  const leftNode =
    left ??
    (backHref ? (
      <Link href={backHref} className={backClassName}>
        <IconArrowLeft className="w-3.5 h-3.5 shrink-0" />
        <span>{backLabel}</span>
      </Link>
    ) : onBack ? (
      <button type="button" onClick={onBack} className={backClassName}>
        <IconArrowLeft className="w-3.5 h-3.5 shrink-0" />
        <span>{backLabel}</span>
      </button>
    ) : null);

  const logoNode = (
    <Link href="/" className="flex items-center select-none group shrink-0">
      <BrandLogo
        variant="wordmark"
        priority
        className={`w-auto transition-all duration-200 motion-reduce:transition-none group-hover:scale-[1.02] ${
          scrolled ? 'h-6' : 'h-7 sm:h-8'
        }`}
      />
    </Link>
  );

  return (
    <>
      {!hidden && (
        <header
          className={`fixed top-0 inset-x-0 z-50 w-full text-[#ECF0F5] pt-[env(safe-area-inset-top)] transition-all duration-200 motion-reduce:transition-none ${
            scrolled
              ? 'bg-[#0B0C0E]/75 backdrop-blur-md border-b border-white/[0.06]'
              : 'bg-[#0B0C0E]/90 border-b border-transparent'
          }`}
        >
          <div
            className={`w-full ${maxWidthClass} mx-auto px-3.5 sm:px-6 transition-all duration-200 motion-reduce:transition-none ${
              scrolled ? 'h-12' : 'h-16'
            } ${
              layout === 'split'
                ? 'flex items-center justify-between gap-4'
                : 'grid grid-cols-3 items-center gap-2'
            }`}
          >
            {layout === 'split' ? (
              <>
                <div className="flex items-center">{leftNode}</div>
                <div className="flex items-center gap-2">
                  {right}
                  {logoNode}
                </div>
              </>
            ) : (
              <>
                <div className="justify-self-start flex items-center">{leftNode}</div>
                <div className="justify-self-center flex items-center">{logoNode}</div>
                <div className="justify-self-end flex items-center">{right}</div>
              </>
            )}
          </div>
        </header>
      )}
      <div
        aria-hidden="true"
        className="h-16 shrink-0 pt-[env(safe-area-inset-top)] box-content"
      />
    </>
  );
}
