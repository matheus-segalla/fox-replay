import React from 'react';
import BrandLogo from '@/components/BrandLogo';

export default function LoadingJogada() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando replay"
      className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans p-4 pb-14 flex flex-col items-center relative overflow-x-hidden"
    >
      <header className="w-full max-w-xl flex justify-between items-center py-2.5 border-b border-[#2D3139] mb-3.5 shrink-0">
        <div className="h-9 w-20 rounded-xl bg-[#18191C] border border-[#2D3139] animate-pulse" />
        <BrandLogo variant="wordmark" priority className="h-7 w-auto opacity-85 animate-brand-pulse" />
        <div className="w-[65px] h-[28px]" />
      </header>

      <main className="w-full max-w-xl space-y-3.5 animate-pulse">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2D3139]">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-[#22242A] shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-[200px]">
                <div className="h-4 w-3/4 rounded-md bg-[#22242A]" />
                <div className="h-3 w-1/2 rounded-md bg-[#22242A]" />
              </div>
            </div>
            <div className="h-7 w-16 rounded-lg bg-[#22242A] shrink-0" />
          </div>

          <div className="max-w-[330px] sm:max-w-[360px] max-h-[58dvh] sm:max-h-none mx-auto w-full aspect-[9/16] rounded-2xl bg-[#000000] border border-[#2D3139] flex items-center justify-center">
            <BrandLogo variant="shield" priority className="w-20 h-20 animate-brand-pulse" />
          </div>
        </div>

        <div className="space-y-2">
          <div className="w-full h-12 rounded-xl bg-[#18191C] border border-[#2D3139]" />
          <div className="grid grid-cols-2 gap-2">
            <div className="h-11 rounded-xl bg-[#18191C] border border-[#2D3139]" />
            <div className="h-11 rounded-xl bg-[#18191C] border border-[#2D3139]" />
          </div>
        </div>
      </main>
    </div>
  );
}
