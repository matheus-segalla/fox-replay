'use client';

import React from 'react';
import Link from 'next/link';
import { IconArrowRight } from '@/components/icons';

export default function FinalCtaSection({ onEncontrarArenaClick }) {
  return (
    <section className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pb-14 pt-6 md:pb-24">
      <div className="rounded-[24px] sm:rounded-[32px] bg-[#18191C] border border-[#2D3139] px-5 py-10 sm:px-12 sm:py-16 text-center relative overflow-hidden">
        {/* Linhas circulares sutis */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none opacity-55"
          viewBox="0 0 800 320"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="400" cy="160" r="220" stroke="#2D3139" strokeWidth="1" />
          <circle
            cx="400"
            cy="160"
            r="160"
            stroke="#F8A902"
            strokeOpacity="0.2"
            strokeWidth="1"
            strokeDasharray="6 8"
          />
        </svg>

        <div className="relative z-10 max-w-2xl mx-auto space-y-6">
          <span className="inline-block text-[11px] font-mono font-bold tracking-[0.2em] uppercase text-[#F8A902]">
            PRONTO PARA REVIVER
          </span>
          <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase text-[#ECF0F5] leading-[0.98]">
            QUAL FOI SEU MELHOR LANCE HOJE?
          </h2>
          <p className="text-[#C4CCD8] text-sm sm:text-base max-w-md mx-auto leading-relaxed">
            Encontre sua arena e reviva os momentos que fizeram a diferença.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onEncontrarArenaClick}
              className="group btn-fox-primary w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-2xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-sm tracking-wide cursor-pointer shadow-[0_10px_25px_-10px_rgba(248,169,2,0.45)]"
            >
              <span>Encontrar minha arena</span>
              <IconArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>

            <Link
              href="/para-arenas"
              className="btn-fox-secondary w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-4 rounded-2xl bg-[#22242A] hover:bg-[#2D3139] text-[#ECF0F5] border border-[#2D3139] font-semibold text-xs sm:text-sm"
            >
              <span>Sou gestor de arena</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
