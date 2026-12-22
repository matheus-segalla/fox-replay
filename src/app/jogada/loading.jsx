import React from 'react';
import BrandLogo from '@/components/BrandLogo';

export default function LoadingJogada() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando replay"
      className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-14 flex flex-col items-center relative overflow-x-hidden"
    >
      <header className="w-full bg-[#0B0C0E]/90">
        <div className="w-full max-w-5xl mx-auto px-3.5 sm:px-6 h-16 grid grid-cols-3 items-center gap-2">
          <div className="justify-self-start h-9 w-20 rounded-xl bg-[#18191C] border border-[#2D3139] animate-pulse" />
          <BrandLogo variant="wordmark" priority className="justify-self-center h-7 w-auto opacity-85 animate-brand-pulse" />
          <div className="justify-self-end w-[65px] h-[28px]" />
        </div>
      </header>

      <main className="w-full max-w-5xl mx-auto px-3 sm:px-4 lg:px-6 pt-2 sm:pt-3 lg:pt-5 pb-4 animate-pulse">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px] gap-3 lg:gap-8 items-start">
          <div className="space-y-2.5 lg:space-y-0">
            <div className="lg:hidden flex items-center justify-between gap-2.5 px-0.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-xl bg-[#22242A] shrink-0" />
                <div className="space-y-1.5 flex-1 max-w-[180px]">
                  <div className="h-3.5 w-3/4 rounded-md bg-[#22242A]" />
                  <div className="h-3 w-1/2 rounded-md bg-[#22242A]" />
                </div>
              </div>
              <div className="h-6 w-20 rounded-lg bg-[#22242A] shrink-0" />
            </div>

            <div className="w-full aspect-[9/16] max-h-[60svh] sm:max-h-[65svh] lg:w-auto lg:h-[min(calc(100svh-112px),760px)] lg:max-h-[calc(100svh-112px)] mx-auto rounded-2xl bg-[#000000] border border-[#2D3139]/80 flex items-center justify-center">
              <BrandLogo variant="shield" priority className="w-20 h-20 animate-brand-pulse" />
            </div>
          </div>

          <div className="lg:bg-[#18191C] lg:border lg:border-[#2D3139] lg:rounded-2xl lg:p-5 space-y-3 lg:space-y-4">
            <div className="hidden lg:flex items-center justify-between gap-3 pb-4 border-b border-[#2D3139]">
              <div className="flex items-center gap-3 flex-1">
                <div className="w-11 h-11 rounded-xl bg-[#22242A] shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-3/4 rounded-md bg-[#22242A]" />
                  <div className="h-3 w-1/2 rounded-md bg-[#22242A]" />
                </div>
              </div>
              <div className="h-7 w-20 rounded-lg bg-[#22242A] shrink-0" />
            </div>

            <div className="space-y-2.5">
              <div className="w-full h-[52px] rounded-xl bg-[#18191C] lg:bg-[#22242A] border border-[#2D3139]" />
              <div className="grid grid-cols-2 gap-2.5">
                <div className="h-[46px] rounded-xl bg-[#18191C] lg:bg-[#22242A] border border-[#2D3139]" />
                <div className="h-[46px] rounded-xl bg-[#18191C] lg:bg-[#22242A] border border-[#2D3139]" />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
