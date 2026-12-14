import React from 'react';

const SKELETON_CARDS = Array.from({ length: 8 });

export default function LoadingArena() {
  return (
    <div className="min-h-dvh bg-[#FCFBF9] text-zinc-900 font-sans pb-16">
      {/* Header Skeleton */}
      <header className="w-full border-b border-zinc-200/80 bg-white/80">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="h-9 w-24 rounded-xl bg-zinc-200/80 animate-pulse" />
          <div className="h-6 w-32 rounded-lg bg-zinc-200/80 animate-pulse" />
          <div className="h-9 w-24 rounded-xl bg-zinc-100 animate-pulse" />
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Card da Arena + Filtros Skeleton */}
        <div className="bg-white border border-zinc-200/90 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5 animate-pulse">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-zinc-200 shrink-0" />
            <div className="space-y-2 flex-1 max-w-xs">
              <div className="h-5 w-3/4 rounded-lg bg-zinc-200" />
              <div className="h-3.5 w-1/2 rounded-md bg-zinc-100" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-zinc-100">
            <div className="h-10 w-44 rounded-xl bg-zinc-100" />
            <div className="h-10 w-24 rounded-xl bg-zinc-100" />
            <div className="h-10 w-28 rounded-xl bg-zinc-100" />
            <div className="h-10 w-24 rounded-xl bg-zinc-100" />
            <div className="h-10 w-28 rounded-xl bg-zinc-100" />
          </div>
        </div>

        {/* Grid de 8 Cards Skeleton */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {SKELETON_CARDS.map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden shadow-xs animate-pulse"
            >
              <div className="p-3.5 pb-2.5 flex justify-between items-center gap-2">
                <div className="h-5 w-24 rounded-full bg-zinc-200/80" />
                <div className="h-4 w-14 rounded-md bg-zinc-200/70" />
              </div>
              <div className="w-full aspect-video bg-zinc-200/80" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
