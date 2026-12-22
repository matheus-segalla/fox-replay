import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

export default function NotFound() {
  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute inset-0 fox-editorial-grid opacity-40 pointer-events-none" />
      <div className="relative z-10 w-full max-w-md bg-[#18191C] border border-[#2D3139] rounded-3xl p-8 text-center space-y-5 shadow-2xl">
        <BrandLogo variant="shield" priority className="w-32 sm:w-40 h-auto mx-auto" />
        <div className="space-y-2">
          <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-widest text-[#F8A902] bg-[#22242A] border border-[#2D3139] px-3 py-1 rounded-full">
            Erro 404
          </span>
          <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-[#ECF0F5]">
            Página não encontrada
          </h1>
          <p className="text-xs sm:text-sm text-[#9FA8B6] leading-relaxed">
            O endereço que você tentou acessar não existe ou foi movido. Volte para a página inicial para encontrar sua arena.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center justify-center w-full py-3.5 px-6 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider transition-all"
        >
          Voltar para o Início
        </Link>
      </div>
    </div>
  );
}
