'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

export default function Navbar() {
    const [scrolled, setScrolled] = useState(false);
    const [menuAberto, setMenuAberto] = useState(false);

    useEffect(() => {
        const handleScroll = () => setScrolled(window.scrollY > 12);
        handleScroll();
        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    useEffect(() => {
        if (!menuAberto) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setMenuAberto(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [menuAberto]);

    const scrollTo = (id) => {
        setMenuAberto(false);
        const element = document.getElementById(id);
        if (element) {
            element.scrollIntoView({ behavior: 'smooth' });
        }
    };

    return (
        <header
            className={`sticky top-0 z-50 w-full transition-all duration-300 border-b ${
                scrolled
                    ? 'bg-[#18191C]/95 backdrop-blur-md border-[#2D3139] shadow-[0_8px_24px_-8px_rgba(0,0,0,0.6)] py-3'
                    : 'bg-[#18191C]/85 backdrop-blur-sm border-[#2D3139]/80 py-3.5'
            }`}
        >
            <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 flex justify-between items-center gap-4">
                {/* LOGOTIPO */}
                <Link href="/" className="flex items-center gap-2.5 select-none group shrink-0">
                    <BrandLogo
                        variant="wordmark"
                        priority
                        className="hidden sm:block h-8 md:h-9 w-auto transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <BrandLogo
                        variant="shield"
                        priority
                        className="block sm:hidden h-8 w-8 transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                    <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider bg-[#22242A] text-[#F8A902] border border-[#2D3139] px-2.5 py-0.5 rounded-full">
                        Arenas
                    </span>
                </Link>

                {/* NAVEGAÇÃO DESKTOP */}
                <nav className="hidden md:flex items-center gap-6 text-xs font-bold uppercase tracking-wider text-[#9FA8B6]">
                    <Link href="/" className="hover:text-[#ECF0F5] transition-colors">
                        Início
                    </Link>
                    <span className="text-[#ECF0F5] border-b-2 border-[#F8A902] pb-0.5">
                        Para Arenas
                    </span>
                    <button
                        type="button"
                        onClick={() => scrollTo('como-funciona')}
                        className="hover:text-[#ECF0F5] transition-colors cursor-pointer"
                    >
                        Como funciona
                    </button>
                    <button
                        type="button"
                        onClick={() => scrollTo('faq')}
                        className="hover:text-[#ECF0F5] transition-colors cursor-pointer"
                    >
                        FAQ
                    </button>
                </nav>

                {/* CTA PRINCIPAL + MENU MOBILE */}
                <div className="flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={() => scrollTo('contato')}
                        className="btn-fox-primary hidden sm:inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider shadow-xs cursor-pointer"
                    >
                        Solicitar demonstração
                    </button>

                    <button
                        type="button"
                        onClick={() => setMenuAberto(!menuAberto)}
                        aria-label={menuAberto ? 'Fechar menu' : 'Abrir menu'}
                        className="md:hidden w-10 h-10 rounded-xl bg-[#22242A] border border-[#2D3139] text-[#ECF0F5] flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            {menuAberto ? (
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                            )}
                        </svg>
                    </button>
                </div>
            </div>

            {/* DROPDOWN MOBILE COMPACTO */}
            <div
                aria-hidden={!menuAberto}
                className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out md:hidden ${
                    menuAberto
                        ? 'grid-rows-[1fr] opacity-100 border-t border-[#2D3139]'
                        : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                }`}
            >
                <div className="overflow-hidden">
                    <div className="bg-[#18191C] px-4 py-4 space-y-2">
                        <Link
                            href="/"
                            onClick={() => setMenuAberto(false)}
                            tabIndex={menuAberto ? 0 : -1}
                            className="block px-3 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5] transition-colors"
                        >
                            Início
                        </Link>
                        <button
                            type="button"
                            onClick={() => scrollTo('como-funciona')}
                            tabIndex={menuAberto ? 0 : -1}
                            className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5] transition-colors cursor-pointer"
                        >
                            Como funciona
                        </button>
                        <button
                            type="button"
                            onClick={() => scrollTo('faq')}
                            tabIndex={menuAberto ? 0 : -1}
                            className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5] transition-colors cursor-pointer"
                        >
                            FAQ
                        </button>
                        <button
                            type="button"
                            onClick={() => scrollTo('contato')}
                            tabIndex={menuAberto ? 0 : -1}
                            className="btn-fox-primary w-full mt-2 px-4 py-3 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider text-center cursor-pointer"
                        >
                            Solicitar demonstração
                        </button>
                    </div>
                </div>
            </div>
        </header>
    );
}
