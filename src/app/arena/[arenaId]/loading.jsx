import React from 'react';
import BrandLogo from '@/components/BrandLogo';

const SKELETON_CARDS = Array.from({ length: 8 });

export default function LoadingArena() {
  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-16 flex flex-col items-center">
      <header className="w-full bg-[#0B0C0E]/90">
        <div className="w-full max-w-6xl mx-auto px-3.5 sm:px-6 h-16 grid grid-cols-3 items-center gap-2">
          <div className="justify-self-start h-9 w-20 rounded-xl bg-[#18191C] border border-[#2D3139] animate-pulse" />
          <BrandLogo variant="wordmark" priority className="justify-self-center h-7 sm:h-8 w-auto opacity-85 animate-brand-pulse" />
          <div className="justify-self-end h-9 w-10 sm:w-28 rounded-xl bg-[#18191C] border border-[#2D3139] animate-pulse" />
        </div>
      </header>

      <main className="w-full max-w-6xl px-4 pt-4 space-y-5">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl overflow-hidden animate-pulse">
          <div className="h-40 sm:h-48 bg-[#22242A]/70" />
          <div className="px-4 sm:px-6 pb-4 sm:pb-5 -mt-10 sm:-mt-12 flex items-end gap-3.5 sm:gap-4">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#22242A] ring-4 ring-[#18191C] border border-[#2D3139] shrink-0" />
            <div className="space-y-2 flex-1 max-w-sm pb-1">
              <div className="h-5 sm:h-6 w-3/4 rounded-lg bg-[#22242A]" />
              <div className="h-3.5 w-1/2 rounded-md bg-[#22242A]" />
            </div>
          </div>

          <div className="border-t border-[#2D3139] bg-[#141518]/65 px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2.5">
            <div className="h-10 w-40 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-36 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-36 rounded-xl bg-[#22242A]" />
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
