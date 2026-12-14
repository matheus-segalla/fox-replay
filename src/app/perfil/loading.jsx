import React from 'react';

const SKELETON_ITEMS = Array.from({ length: 6 });

export default function LoadingPerfil() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando perfil"
      className="min-h-dvh bg-zinc-50 text-zinc-900 font-sans pb-16"
    >
      {/* Header Skeleton */}
      <header className="w-full border-b border-zinc-200/80 bg-white">
        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 h-16 flex items-center justify-between animate-pulse">
          <div className="h-6 w-32 rounded-lg bg-zinc-200/80" />
          <div className="h-9 w-24 rounded-xl bg-zinc-200/80" />
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-5 sm:px-6 py-8 space-y-6 animate-pulse">
        {/* Card de Resumo do Atleta */}
        <div className="bg-white border border-zinc-200/90 rounded-2xl p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-zinc-200 shrink-0" />
            <div className="space-y-2">
              <div className="h-5 w-44 rounded-lg bg-zinc-200" />
              <div className="h-3.5 w-56 rounded-md bg-zinc-100" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-10 w-32 rounded-xl bg-zinc-100" />
            <div className="h-10 w-28 rounded-xl bg-zinc-100" />
          </div>
        </div>

        {/* Grid de Lances Salvos */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SKELETON_ITEMS.map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-zinc-200/90 rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="w-full aspect-video bg-zinc-200/80" />
              <div className="p-4 space-y-2">
                <div className="h-4 w-2/3 rounded-md bg-zinc-200" />
                <div className="h-3 w-1/2 rounded-md bg-zinc-100" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
