import React from 'react';

export default function LoadingJogada() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando replay"
      className="min-h-dvh bg-zinc-50 text-zinc-900 font-sans p-4 pb-14 flex flex-col items-center relative overflow-x-hidden"
    >
      {/* Header Skeleton */}
      <header className="w-full max-w-xl flex justify-between items-center py-2.5 border-b border-zinc-200/80 mb-3.5 shrink-0 animate-pulse">
        <div className="h-9 w-20 rounded-xl bg-zinc-200/80" />
        <div className="h-5 w-28 rounded-lg bg-zinc-200/80" />
        <div className="w-[65px] h-[28px]" />
      </header>

      <main className="w-full max-w-xl space-y-3.5 animate-pulse">
        {/* Card principal do player */}
        <div className="bg-white border border-zinc-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
          {/* Cabeçalho da arena/quadra */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-100">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-zinc-200 shrink-0" />
              <div className="space-y-1.5 flex-1 max-w-[200px]">
                <div className="h-4 w-3/4 rounded-md bg-zinc-200" />
                <div className="h-3 w-1/2 rounded-md bg-zinc-100" />
              </div>
            </div>
            <div className="h-7 w-16 rounded-lg bg-zinc-100 shrink-0" />
          </div>

          {/* Player 9:16 Skeleton */}
          <div className="max-w-[330px] sm:max-w-[360px] max-h-[58dvh] sm:max-h-none mx-auto w-full aspect-[9/16] rounded-2xl bg-zinc-900/90 border border-zinc-800 flex items-center justify-center">
            <div className="w-12 h-12 rounded-full bg-zinc-800/90 border border-zinc-700" />
          </div>
        </div>

        {/* CTA Principal + Ações Secundárias */}
        <div className="space-y-2">
          <div className="w-full h-12 rounded-xl bg-zinc-200" />
          <div className="grid grid-cols-2 gap-2">
            <div className="h-11 rounded-xl bg-white border border-zinc-200" />
            <div className="h-11 rounded-xl bg-white border border-zinc-200" />
          </div>
        </div>
      </main>
    </div>
  );
}
