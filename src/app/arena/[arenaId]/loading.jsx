import React from 'react';
import BrandLogo from '@/components/BrandLogo';

const SKELETON_CARDS = Array.from({ length: 8 });

export default function LoadingArena() {
  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-16">
      <header className="w-full border-b border-[#2D3139] bg-[#18191C]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="h-9 w-24 rounded-xl bg-[#22242A] animate-pulse" />
          <BrandLogo variant="wordmark" priority className="h-7 w-auto opacity-85 animate-brand-pulse" />
          <div className="h-9 w-24 rounded-xl bg-[#22242A] animate-pulse" />
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-5 sm:p-6 shadow-xs space-y-5 animate-pulse">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#22242A] shrink-0" />
            <div className="space-y-2 flex-1 max-w-xs">
              <div className="h-5 w-3/4 rounded-lg bg-[#22242A]" />
              <div className="h-3.5 w-1/2 rounded-md bg-[#22242A]" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#2D3139]">
            <div className="h-10 w-44 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-24 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-28 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-24 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-28 rounded-xl bg-[#22242A]" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {SKELETON_CARDS.map((_, idx) => (
            <div
              key={idx}
              className="bg-[#18191C] border border-[#2D3139] rounded-2xl overflow-hidden shadow-xs animate-pulse"
            >
              <div className="p-3.5 pb-2.5 flex justify-between items-center gap-2">
                <div className="h-5 w-24 rounded-full bg-[#22242A]" />
                <div className="h-4 w-14 rounded-md bg-[#22242A]" />
              </div>
              <div className="w-full aspect-video bg-[#22242A]" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
