'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import BrandLogo from '@/components/BrandLogo';
import { IconPlay, IconPause, IconDownload, IconShare } from '@/components/icons';

export default function ExperienceSection() {
  const [reproduzindo, setReproduzindo] = useState(true);

  return (
    <section className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 py-12 md:py-20 border-t border-[#2D3139]">
      <div className="rounded-[24px] sm:rounded-[32px] bg-[#18191C] border border-[#2D3139] p-5 sm:p-10 md:p-14 relative overflow-hidden">
        {/* Geometria de quadra sutil ao fundo do card */}
        <svg
          className="absolute -right-24 -bottom-24 w-[420px] h-[420px] pointer-events-none opacity-55"
          viewBox="0 0 400 400"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="200" cy="200" r="170" stroke="#2D3139" strokeWidth="1" />
          <circle cx="200" cy="200" r="120" stroke="#F8A902" strokeOpacity="0.2" strokeWidth="1" />
        </svg>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center relative z-10">
          {/* Composição visual do Smartphone */}
          <div className="lg:col-span-6 flex justify-center order-2 lg:order-1">
            <div className="relative w-full max-w-[300px] sm:max-w-[320px]">
              {/* Card flutuante de status */}
              <div className="hidden sm:flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-[#22242A] border border-[#2D3139] shadow-[0_12px_30px_-12px_rgba(0,0,0,0.75)] absolute -left-10 top-12 z-20">
                <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
                <div className="text-left">
                  <span className="block text-[10px] font-mono font-bold text-[#ECF0F5] uppercase">
                    LANCE SALVO
                  </span>
                  <span className="block text-[10px] text-[#9FA8B6]">
                    Quadra 01 &bull; 1080p
                  </span>
                </div>
              </div>

              {/* Smartphone */}
              <div className="rounded-[34px] bg-[#0B0C0E] p-3 border border-[#2D3139] shadow-[0_28px_60px_-20px_rgba(0,0,0,0.85)]">
                <div className="rounded-[24px] overflow-hidden bg-[#000000] relative aspect-[9/15] flex flex-col justify-between">
                  <Image
                    src="/images/hero-beach-tennis.jpg"
                    alt="Jogada esportiva em reprodução no celular"
                    fill
                    loading="lazy"
                    sizes="(max-width: 640px) 280px, 320px"
                    className={`object-cover object-[55%_25%] transition-transform duration-700 ${
                      reproduzindo ? 'scale-105' : 'scale-100'
                    }`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0E] via-[#0B0C0E]/15 to-[#0B0C0E]/60" />

                  {/* Topo do player */}
                  <div className="relative z-10 p-4 flex items-center justify-between">
                    <BrandLogo variant="wordmark" className="h-4 w-auto" />
                    <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#0B0C0E]/70 text-[#ECF0F5] border border-[#2D3139] backdrop-blur-sm">
                      {reproduzindo ? 'REPRODUZINDO' : 'PAUSADO'}
                    </span>
                  </div>

                  {/* Controle central Play/Pause */}
                  <div className="relative z-10 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setReproduzindo((prev) => !prev)}
                      aria-label={reproduzindo ? 'Pausar demonstração' : 'Reproduzir demonstração'}
                      className="btn-fox-primary w-14 h-14 rounded-full bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] flex items-center justify-center shadow-lg cursor-pointer"
                    >
                      {reproduzindo ? (
                        <IconPause className="w-5 h-5" />
                      ) : (
                        <IconPlay className="w-5 h-5 ml-0.5" />
                      )}
                    </button>
                  </div>

                  {/* Controles inferiores simulados */}
                  <div className="relative z-10 p-4 space-y-3">
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                        <div
                          className={`h-full rounded-full bg-[#F8A902] transition-all duration-500 ${
                            reproduzindo ? 'w-3/4' : 'w-1/2'
                          }`}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono text-white/80">
                        <span>{reproduzindo ? '00:22' : '00:15'}</span>
                        <span>00:30</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-5 gap-2">
                      <div className="col-span-4 py-2.5 rounded-xl bg-[#22242A] border border-[#2D3139] text-[#ECF0F5] text-[11px] font-extrabold uppercase tracking-wide flex items-center justify-center gap-1.5">
                        <IconDownload className="w-3.5 h-3.5 text-[#F8A902]" />
                        <span>Baixar vídeo</span>
                      </div>
                      <div className="col-span-1 py-2.5 rounded-xl bg-[#22242A]/80 border border-[#2D3139] text-[#ECF0F5] flex items-center justify-center backdrop-blur-sm">
                        <IconShare className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Texto editorial */}
          <div className="lg:col-span-6 space-y-6 order-1 lg:order-2 text-left">
            <span className="inline-block text-[11px] font-mono font-bold tracking-[0.2em] uppercase text-[#F8A902]">
              SEU MELHOR MOMENTO
            </span>
            <h2 className="text-3xl sm:text-5xl font-black tracking-tight uppercase text-[#ECF0F5] leading-[0.98]">
              JOGUE.
              <span className="block">REVIVA.</span>
              <span className="block text-[#F8A902]">COMPARTILHE.</span>
            </h2>
            <p className="text-[#C4CCD8] text-sm sm:text-base leading-relaxed max-w-md">
              Reviva os momentos mais incríveis da sua partida e compartilhe suas melhores jogadas com quem estava lá.
            </p>

            <div className="grid grid-cols-2 gap-4 pt-2 max-w-md">
              <div className="rounded-2xl bg-[#0B0C0E] border border-[#2D3139] p-4">
                <span className="block text-lg font-black text-[#ECF0F5]">30s</span>
                <span className="text-xs text-[#9FA8B6]">
                  Recorte imediato do ponto decisivo
                </span>
              </div>
              <div className="rounded-2xl bg-[#0B0C0E] border border-[#2D3139] p-4">
                <span className="block text-lg font-black text-[#F8A902]">1080p</span>
                <span className="text-xs text-[#9FA8B6]">
                  Qualidade pronta para redes sociais
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
