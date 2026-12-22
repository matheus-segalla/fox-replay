import React from 'react';
import BrandLogo from '@/components/BrandLogo';

export default function LoadingDashboard() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando Painel da Arena"
      className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-16"
    >
      {/* Header Skeleton */}
      <header className="w-full border-b border-[#2D3139] bg-[#18191C]">
        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 h-16 flex items-center justify-between">
          <BrandLogo variant="wordmark" priority className="h-8 w-auto opacity-80 animate-brand-pulse" />
          <div className="h-9 w-24 rounded-xl bg-[#22242A] animate-pulse" />
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-5 sm:px-6 py-8 space-y-7 animate-pulse">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl px-5 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-2 w-full sm:w-auto">
            <div className="h-4 w-40 rounded-full bg-[#22242A]" />
            <div className="h-9 w-full sm:w-64 rounded-xl bg-[#22242A]" />
          </div>
          <div className="h-9 w-48 rounded-xl bg-[#22242A] shrink-0" />
        </div>

        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-3 w-full max-w-xl">
            <div className="h-4 w-44 rounded-full bg-[#22242A]" />
            <div className="h-6 w-64 rounded-lg bg-[#22242A]" />
            <div className="h-4 w-full rounded-md bg-[#22242A]" />
          </div>
          <div className="w-36 h-36 rounded-2xl bg-[#22242A] shrink-0" />
        </div>

        <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-xl bg-[#22242A]" />
            <div className="h-24 rounded-xl bg-[#22242A]" />
            <div className="h-24 rounded-xl bg-[#22242A]" />
          </div>
        </div>
      </main>
    </div>
  );
}
