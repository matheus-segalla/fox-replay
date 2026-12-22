'use client';

import React from 'react';
import EditorialImage from './EditorialImage';

export default function FinalConversionSection() {
    const scrollToContato = () => {
        const el = document.getElementById('contato');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
    };

    return (
        <section className="scroll-mt-24">
            <div className="relative rounded-3xl overflow-hidden border border-[#2D3139] bg-[#18191C] p-6 sm:p-10 lg:p-12 shadow-[0_16px_45px_-20px_rgba(0,0,0,0.8)]">
                {/* Círculo geométrico decorativo sutil */}
                <div
                    className="pointer-events-none absolute -right-24 -top-24 w-72 h-72 rounded-full border border-[#2D3139] bg-[#F8A902]/10"
                    aria-hidden="true"
                />

                <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    <div className="lg:col-span-7 space-y-4 text-center lg:text-left">
                        <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[#F8A902] bg-[#22242A] px-3.5 py-1 rounded-full border border-[#2D3139]">
                            Próximo Passo
                        </span>
                        <h2 className="text-2xl sm:text-4xl font-black text-[#ECF0F5] uppercase tracking-tight leading-tight">
                            Sua arena está pronta para o{' '}
                            <span className="text-[#F8A902]">próximo nível?</span>
                        </h2>
                        <p className="text-xs sm:text-base text-[#C4CCD8] leading-relaxed max-w-xl mx-auto lg:mx-0">
                            Descubra como o FOX Replay pode transformar a experiência dos seus atletas.
                        </p>
                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={scrollToContato}
                                className="w-full sm:w-auto px-7 py-4 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs sm:text-sm uppercase tracking-wider shadow-xs transition-all active:scale-[0.98] cursor-pointer min-h-[48px]"
                            >
                                Solicitar diagnóstico da minha arena
                            </button>
                        </div>
                    </div>

                    <div className="lg:col-span-5">
                        <div className="relative aspect-[16/10] rounded-2xl overflow-hidden border border-[#2D3139] bg-[#0B0C0E]">
                            <EditorialImage
                                src="/images/para-arenas/cta-final-arena.jpg"
                                alt="Complexo esportivo com quadras iluminadas"
                                sizes="(max-width: 1024px) 100vw, 40vw"
                                className="object-cover"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
