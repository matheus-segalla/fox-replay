import React from 'react';
import BrandLogo from '@/components/BrandLogo';

const SKELETON_ITEMS = Array.from({ length: 6 });

export default function LoadingPerfil() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando perfil"
      className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-16"
    >
      <header className="w-full border-b border-[#2D3139] bg-[#18191C]">
        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
          <BrandLogo variant="wordmark" priority className="h-8 w-auto opacity-85 animate-brand-pulse" />
          <div className="h-9 w-24 rounded-xl bg-[#22242A] animate-pulse" />
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-5 sm:px-6 py-8 space-y-6 animate-pulse">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#22242A] shrink-0" />
            <div className="space-y-2">
              <div className="h-5 w-44 rounded-lg bg-[#22242A]" />
              <div className="h-3.5 w-56 rounded-md bg-[#22242A]" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-10 w-32 rounded-xl bg-[#22242A]" />
            <div className="h-10 w-28 rounded-xl bg-[#22242A]" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SKELETON_ITEMS.map((_, idx) => (
            <div
              key={idx}
              className="bg-[#18191C] border border-[#2D3139] rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="w-full aspect-video bg-[#22242A]" />
              <div className="p-4 space-y-2">
                <div className="h-4 w-2/3 rounded-md bg-[#22242A]" />
                <div className="h-3 w-1/2 rounded-md bg-[#22242A]" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
