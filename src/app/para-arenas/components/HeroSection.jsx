'use client';

import React from 'react';
import BrandLogo from '@/components/BrandLogo';
import EditorialImage from './EditorialImage';

export default function HeroSection() {
    const scrollTo = (id) => {
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
    };

    return (
        <section className="pt-8 sm:pt-12 lg:pt-16 pb-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                {/* COLUNA ESQUERDA — EDITORIAL B2B */}
                <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#18191C] border border-[#2D3139] text-[#ECF0F5]">
                        <span className="w-2 h-2 rounded-full bg-[#F8A902]" />
                        <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.14em]">
                            Tecnologia inteligente para arenas esportivas
                        </span>
                    </div>

                    <h1 className="text-3xl sm:text-5xl lg:text-[52px] font-black text-[#ECF0F5] tracking-tight leading-[1.05] uppercase">
                        Transforme sua arena em uma{' '}
                        <span className="text-[#F8A902]">experiência extraordinária.</span>
                    </h1>

                    <p className="text-sm sm:text-base text-[#C4CCD8] leading-relaxed max-w-xl mx-auto lg:mx-0">
                        Ofereça aos seus atletas a possibilidade de reviver seus melhores momentos. Com o FOX Replay, cada grande jogada pode se transformar em uma experiência que continua depois da partida.
                    </p>

                    {/* CTAs */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 pt-1">
                        <button
                            type="button"
                            onClick={() => scrollTo('contato')}
                            className="btn-fox-primary px-6 py-4 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs sm:text-sm uppercase tracking-wider shadow-sm cursor-pointer min-h-[48px]"
                        >
                            Quero levar o FOX Replay para minha arena
                        </button>
                        <button
                            type="button"
                            onClick={() => scrollTo('como-funciona')}
                            className="btn-fox-secondary px-6 py-4 rounded-xl bg-[#18191C] hover:bg-[#22242A] text-[#ECF0F5] border border-[#2D3139] font-bold text-xs sm:text-sm uppercase tracking-wider cursor-pointer min-h-[48px]"
                        >
                            Ver como funciona
                        </button>
                    </div>

                    {/* 3 DIFERENCIAIS */}
                    <div className="pt-3 flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-2.5 text-xs font-semibold text-[#C4CCD8]">
                        {[
                            'Sem operador dedicado',
                            'Acesso pelo QR Code',
                            'Implantação personalizada',
                        ].map((item) => (
                            <div key={item} className="flex items-center gap-2">
                                <span className="w-4 h-4 rounded-full bg-[#22242A] border border-[#2D3139] text-[#F8A902] flex items-center justify-center shrink-0">
                                    <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                    </svg>
                                </span>
                                <span>{item}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* COLUNA DIREITA — COMPOSIÇÃO VISUAL CINEMATOGRÁFICA */}
                <div className="lg:col-span-6 relative">
                    <div className="relative rounded-3xl overflow-hidden border border-[#2D3139] bg-[#18191C] p-2 sm:p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.85)]">
                        <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#0B0C0E]">
                            <EditorialImage
                                src="/images/para-arenas/hero-arena.jpg"
                                alt="Arena de Beach Tennis equipada com FOX Replay"
                                priority
                                sizes="(max-width: 1024px) 100vw, 50vw"
                                className="object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-black/35 pointer-events-none" />

                            {/* OVERLAYS DISCRETOS DE TELEMETRIA */}
                            <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#18191C]/92 backdrop-blur-md border border-[#2D3139] shadow-xs">
                                    <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse" />
                                    <span className="text-[10px] font-mono font-extrabold tracking-wider text-[#ECF0F5]">
                                        REC &bull; QUADRA 01
                                    </span>
                                </div>
                                <span className="px-3 py-1.5 rounded-full bg-[#0B0C0E]/85 border border-[#2D3139] backdrop-blur-md text-[#ECF0F5] text-[10px] font-mono font-bold tracking-wider">
                                    REPLAY 30S
                                </span>
                            </div>

                            {/* MINI MOCKUP DE SMARTPHONE NO CANTO INFERIOR */}
                            <div className="hidden sm:flex absolute bottom-3.5 right-3.5 w-44 rounded-2xl bg-[#18191C]/95 backdrop-blur-md border border-[#2D3139] p-2.5 shadow-lg flex-col gap-2">
                                <div className="flex items-center justify-between">
                                    <BrandLogo variant="wordmark" className="h-3.5 w-auto" />
                                    <span className="text-[9px] font-mono text-[#9FA8B6]">MP4 HD</span>
                                </div>
                                <div className="relative h-20 rounded-xl overflow-hidden bg-[#0B0C0E]">
                                    <EditorialImage
                                        src="/images/para-arenas/esporte-beach-tennis.jpg"
                                        alt="Prévia de replay no smartphone"
                                        sizes="180px"
                                        className="object-cover opacity-90"
                                    />
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                                        <span className="w-7 h-7 rounded-full bg-[#F8A902] text-[#0B0C0E] flex items-center justify-center shadow-sm">
                                            <svg className="w-3.5 h-3.5 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
                                                <path d="M8 5v14l11-7z" />
                                            </svg>
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between text-[9px] font-bold text-[#9FA8B6]">
                                    <span>Lance salvo</span>
                                    <span className="text-[#F8A902]">Baixar ↓</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
