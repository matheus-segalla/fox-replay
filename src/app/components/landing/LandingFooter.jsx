import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

export default function LandingFooter() {
  return (
    <footer className="relative z-10 w-full border-t border-[#2D3139] bg-[#18191C]/95 py-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
        {/* Logotipo */}
        <Link href="/" className="flex items-center select-none">
          <BrandLogo variant="wordmark" className="h-8 w-auto" />
        </Link>

        {/* Links institucionais, arenas e suporte */}
        <nav
          aria-label="Links do rodapé"
          className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-[#9FA8B6]"
        >
          <Link href="/entrar" className="hover:text-[#ECF0F5] transition-colors">
            Acesso Atleta e Gestor
          </Link>
          <Link href="/para-arenas" className="hover:text-[#FBBF24] transition-colors">
            Para Arenas
          </Link>
          <Link href="/para-arenas#faq" className="hover:text-[#ECF0F5] transition-colors">
            Suporte e Dúvidas
          </Link>
          <Link href="/termos" className="hover:text-[#ECF0F5] transition-colors">
            Termos de Uso
          </Link>
          <Link href="/privacidade" className="hover:text-[#ECF0F5] transition-colors">
            Política de Privacidade
          </Link>
        </nav>

        {/* Direitos reservados */}
        <p className="text-[11px] text-[#8A93A2] font-medium">
          © {new Date().getFullYear()} FOX REPLAY. Todos os direitos reservados.
        </p>
      </div>
    </footer>
  );
}
