import React from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { montarUrlWhatsAppSuporte } from '@/lib/auth';

export default function Footer() {
    const urlSuporte = montarUrlWhatsAppSuporte('Olá equipe FOX Replay! Gostaria de falar com o suporte comercial para arenas.');

    return (
        <footer className="w-full border-t border-[#2D3139] py-10 z-10 bg-[#18191C]/95">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
                <Link href="/" className="flex items-center select-none">
                    <BrandLogo variant="wordmark" className="h-8 w-auto" />
                </Link>

                <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-semibold text-[#9FA8B6]">
                    <Link href="/" className="hover:text-[#ECF0F5] transition-colors">
                        Início
                    </Link>
                    <Link href="/#arenas" className="hover:text-[#ECF0F5] transition-colors">
                        Arenas
                    </Link>
                    <a href="#como-funciona" className="hover:text-[#ECF0F5] transition-colors">
                        Como funciona
                    </a>
                    <a href="#faq" className="hover:text-[#ECF0F5] transition-colors">
                        FAQ
                    </a>
                    <a
                        href={urlSuporte}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-[#FBBF24] transition-colors"
                    >
                        Suporte Comercial
                    </a>
                    <Link href="/termos" className="hover:text-[#ECF0F5] transition-colors">
                        Termos de Uso
                    </Link>
                    <Link href="/privacidade" className="hover:text-[#ECF0F5] transition-colors">
                        Política de Privacidade
                    </Link>
                </nav>

                <p className="text-[11px] text-[#8A93A2] font-medium">
                    © {new Date().getFullYear()} FOX REPLAY. Todos os direitos reservados.
                </p>
            </div>
        </footer>
    );
}
