import React from 'react';

export default function LoadingDashboard() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando Painel da Arena"
      className="min-h-dvh bg-zinc-50 text-zinc-900 font-sans pb-16"
    >
      {/* Header Skeleton */}
      <header className="w-full border-b border-zinc-200/80 bg-white">
        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 h-16 flex items-center justify-between animate-pulse">
          <div className="h-6 w-36 rounded-lg bg-zinc-200/80" />
          <div className="h-9 w-24 rounded-xl bg-zinc-200/80" />
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-5 sm:px-6 py-8 space-y-7 animate-pulse">
        {/* Barra de Unidade Ativa */}
        <div className="bg-white border border-zinc-200/90 rounded-2xl px-5 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="space-y-2 w-full sm:w-auto">
            <div className="h-4 w-40 rounded-full bg-zinc-200" />
            <div className="h-9 w-full sm:w-64 rounded-xl bg-zinc-100" />
          </div>
          <div className="h-9 w-48 rounded-xl bg-zinc-200/80 shrink-0" />
        </div>

        {/* Bento 1: Placa QR */}
        <div className="bg-white border border-zinc-200/90 rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-3 w-full max-w-xl">
            <div className="h-4 w-44 rounded-full bg-zinc-200" />
            <div className="h-6 w-64 rounded-lg bg-zinc-200" />
            <div className="h-4 w-full rounded-md bg-zinc-100" />
            <div className="flex gap-3 pt-1">
              <div className="h-10 w-44 rounded-xl bg-zinc-200" />
              <div className="h-10 w-36 rounded-xl bg-zinc-100" />
            </div>
          </div>
          <div className="w-36 h-36 rounded-2xl bg-zinc-100 shrink-0" />
        </div>

        {/* Bento 2: Métricas */}
        <div className="bg-white border border-zinc-200/90 rounded-2xl p-6 space-y-4">
          <div className="flex justify-between items-center">
            <div className="h-5 w-48 rounded-lg bg-zinc-200" />
            <div className="h-8 w-52 rounded-xl bg-zinc-100" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-24 rounded-xl bg-zinc-100" />
            <div className="h-24 rounded-xl bg-zinc-100" />
            <div className="h-24 rounded-xl bg-zinc-100" />
          </div>
        </div>

        {/* Bento 3: Quadras */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="h-64 rounded-2xl bg-white border border-zinc-200/90 p-6 space-y-4">
            <div className="h-5 w-36 rounded-lg bg-zinc-200" />
            <div className="h-10 w-full rounded-xl bg-zinc-100" />
            <div className="h-10 w-full rounded-xl bg-zinc-200" />
          </div>
          <div className="md:col-span-2 space-y-3">
            <div className="h-20 rounded-2xl bg-white border border-zinc-200/90" />
            <div className="h-20 rounded-2xl bg-white border border-zinc-200/90" />
            <div className="h-20 rounded-2xl bg-white border border-zinc-200/90" />
          </div>
        </div>
      </main>
    </div>
  );
}
