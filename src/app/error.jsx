'use client';

import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

export default function GlobalError({ reset }) {
  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 fox-editorial-grid opacity-40 pointer-events-none" />
      <div className="relative z-10 w-full max-w-md bg-[#18191C] border border-[#2D3139] rounded-3xl p-8 text-center space-y-5 shadow-2xl">
        <BrandLogo variant="shield" priority className="w-32 sm:w-40 h-auto mx-auto" />
        <div className="space-y-2">
          <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-widest text-[#F87171] bg-[#EF4444]/10 border border-[#EF4444]/30 px-3 py-1 rounded-full">
            Erro Inesperado
          </span>
          <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-[#ECF0F5]">
            Algo não saiu como esperado
          </h1>
          <p className="text-xs sm:text-sm text-[#9FA8B6] leading-relaxed">
            Ocorreu uma falha temporária ao carregar esta tela. Você pode tentar novamente ou voltar para o início.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => reset?.()}
            className="flex-1 py-3.5 px-5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider transition-all cursor-pointer"
          >
            Tentar Novamente
          </button>
          <Link
            href="/"
            className="flex-1 py-3.5 px-5 rounded-xl bg-[#22242A] hover:bg-[#2D3139] text-[#ECF0F5] border border-[#2D3139] font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center"
          >
            Início
          </Link>
        </div>
      </div>
    </div>
  );
}
