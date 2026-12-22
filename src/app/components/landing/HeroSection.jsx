'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { getIniciais } from '@/lib/formatters';
import {
  IconSearch,
  IconMapPin,
  IconArrowRight,
  IconX,
  IconPlay,
  IconDownload,
} from '@/components/icons';

export default function HeroSection({
  termoBusca,
  setTermoBusca,
  arenasFiltradas,
  ultimaArena,
  acessarArena,
  entrandoArenaId,
  abrirModalCidades,
  searchInputRef,
}) {
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [dropdownVisivel, setDropdownVisivel] = useState(false);
  const [indiceAtivo, setIndiceAtivo] = useState(-1);
  const buscaWrapperRef = useRef(null);

  useEffect(() => {
    if (!dropdownVisivel) return;
    const onPointerDown = (e) => {
      if (buscaWrapperRef.current && !buscaWrapperRef.current.contains(e.target)) {
        setDropdownVisivel(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDropdownVisivel(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownVisivel]);

  const handleMouseMove = (e) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 10;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * 10;
    setParallax({ x, y });
  };

  const handleMouseLeave = () => {
    setParallax({ x: 0, y: 0 });
  };

  const handleExecutarBusca = (e) => {
    e.preventDefault();
    if (!termoBusca.trim()) {
      searchInputRef?.current?.focus();
      return;
    }
    if (arenasFiltradas.length > 0) {
      const idxAlvo = indiceAtivo >= 0 && indiceAtivo < arenasFiltradas.length ? indiceAtivo : 0;
      acessarArena(arenasFiltradas[idxAlvo]);
      return;
    }
    searchInputRef?.current?.focus();
  };

  const handleBuscaKeyDown = (e) => {
    if (!dropdownVisivel || arenasFiltradas.length === 0) return;
    const limite = Math.min(arenasFiltradas.length, 12);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceAtivo((prev) => (prev + 1) % limite);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceAtivo((prev) => (prev <= 0 ? limite - 1 : prev - 1));
    } else if (e.key === 'Enter' && indiceAtivo >= 0 && indiceAtivo < limite) {
      e.preventDefault();
      acessarArena(arenasFiltradas[indiceAtivo]);
    }
  };

  return (
    <section
      id="buscar-arena"
      className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-10 sm:pt-8 sm:pb-16 md:pt-12 md:pb-20"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-12 items-center">
        {/* LADO ESQUERDO — EDITORIAL + BUSCA UNIFICADA */}
        <div className="lg:col-span-6 relative z-30 text-left animate-fadeIn min-w-0">
          {/* Headline Principal com clamp() */}
          <h1 className="text-[clamp(1.85rem,7.2vw,3.5rem)] font-black tracking-tight uppercase leading-[1.02] text-[#ECF0F5] break-words">
            <span className="block">SEUS LANCES</span>
            <span className="block mt-0.5 sm:mt-1">ALÉM DOS</span>
            <span className="block mt-1">
              LIMITES <span className="text-fox-gold">DA QUADRA.</span>
            </span>
          </h1>

          {/* Subtítulo */}
          <p className="mt-4 mb-6 text-[#C4CCD8] text-[13px] sm:text-base max-w-lg leading-relaxed font-normal">
            Aperte o botão físico na quadra, encontre sua arena e reviva seus melhores momentos em poucos segundos.
          </p>

          {/* COMPONENTE DE BUSCA UNIFICADO */}
          <div ref={buscaWrapperRef} className="relative z-40 max-w-xl">
            <form
              onSubmit={handleExecutarBusca}
              className="rounded-2xl bg-[#18191C] border border-[#2D3139] p-3 sm:p-3.5 shadow-[0_14px_34px_-16px_rgba(0,0,0,0.75)] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <label
                  htmlFor="hero-arena-search"
                  className="text-[10px] font-mono font-bold tracking-[0.16em] uppercase text-[#C4CCD8]"
                >
                  ENCONTRE SUA ARENA
                </label>
                <button
                  type="button"
                  onClick={abrirModalCidades}
                  className="text-[11px] font-semibold text-[#9FA8B6] hover:text-[#FBBF24] transition-colors inline-flex items-center gap-1 cursor-pointer py-0.5"
                >
                  <IconMapPin className="w-3 h-3 text-[#F8A902]" />
                  <span>Explorar por cidade</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    id="hero-arena-search"
                    ref={searchInputRef}
                    type="text"
                    value={termoBusca}
                    onFocus={() => {
                      if (termoBusca.trim()) setDropdownVisivel(true);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTermoBusca(val);
                      setIndiceAtivo(-1);
                      setDropdownVisivel(Boolean(val.trim()));
                    }}
                    onKeyDown={handleBuscaKeyDown}
                    placeholder="Nome da arena ou cidade..."
                    aria-label="Buscar arena por nome ou cidade"
                    className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder-[#8A93A2] text-sm font-medium transition-all focus:outline-none focus:border-[#F8A902] focus:ring-3 focus:ring-[#F8A902]/15"
                  />
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#F8A902] pointer-events-none">
                    <IconSearch className="w-4 h-4" />
                  </span>
                  {termoBusca && (
                    <button
                      type="button"
                      onClick={() => {
                        setTermoBusca('');
                        setDropdownVisivel(false);
                      }}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#9FA8B6] hover:text-[#ECF0F5] bg-[#22242A] border border-[#2D3139] rounded-full w-8 h-8 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                      aria-label="Limpar busca"
                      title="Limpar busca"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  className="group btn-fox-primary h-11 px-5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs sm:text-sm tracking-wide cursor-pointer inline-flex items-center justify-center gap-2 shrink-0"
                >
                  <span>Encontrar minha arena</span>
                  <IconArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              </div>
            </form>

            {/* Dropdown de Resultados */}
            {termoBusca.trim() && dropdownVisivel && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#18191C] border border-[#2D3139] rounded-2xl shadow-[0_22px_48px_-12px_rgba(0,0,0,0.8)] overflow-hidden max-h-[42dvh] sm:max-h-[260px] overflow-y-auto overscroll-contain z-50 divide-y divide-[#2D3139]/70 text-left animate-dropdown-enter">
                {arenasFiltradas.length === 0 ? (
                  <div className="p-5 text-center text-[#9FA8B6] text-xs font-medium space-y-2">
                    <p>Nenhuma arena encontrada para &quot;{termoBusca}&quot;.</p>
                    <button
                      type="button"
                      onClick={abrirModalCidades}
                      className="text-[#F8A902] hover:text-[#FBBF24] font-bold hover:underline text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Ver lista completa por cidades</span>
                      <IconArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <>
                    {arenasFiltradas.slice(0, 12).map((arena, idx) => (
                      <button
                        key={arena.id}
                        type="button"
                        onClick={() => acessarArena(arena)}
                        className={`w-full p-3.5 hover:bg-[#22242A] cursor-pointer transition-colors flex items-center justify-between group text-left min-h-[48px] ${
                          idx === indiceAtivo ? 'bg-[#22242A]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#22242A] group-hover:bg-[#F8A902]/20 text-[#F8A902] border border-[#2D3139] flex items-center justify-center text-xs font-black tracking-wider transition-colors shrink-0">
                            {getIniciais(arena.nome)}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold text-[#ECF0F5] group-hover:text-[#FBBF24] transition-colors uppercase truncate">
                              {arena.nome}
                            </h4>
                            <p className="text-[11px] text-[#9FA8B6] font-medium flex items-center gap-1 mt-0.5 truncate">
                              <IconMapPin className="w-3 h-3 text-[#8A93A2] shrink-0" />
                              <span className="truncate">
                                {arena.cidade || 'Localização não informada'}{' '}
                                {arena.estado ? `• ${arena.estado}` : ''}
                              </span>
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[#9FA8B6] group-hover:text-[#FBBF24] transition-colors flex items-center gap-1 shrink-0 ml-2">
                          {entrandoArenaId === arena.id ? (
                            <>
                              <span className="w-3.5 h-3.5 border-2 border-[#F8A902] border-t-transparent rounded-full animate-spin" />
                              <span className="text-[#F8A902]">Abrindo...</span>
                            </>
                          ) : (
                            <>
                              <span>Ver lances</span>
                              <IconArrowRight className="w-3.5 h-3.5" />
                            </>
                          )}
                        </span>
                      </button>
                    ))}
                    {arenasFiltradas.length > 12 && (
                      <div className="px-4 py-2.5 bg-[#0B0C0E] text-[11px] text-[#9FA8B6] font-medium flex items-center justify-between gap-2">
                        <span>Exibindo 12 de {arenasFiltradas.length} resultados</span>
                        <button
                          type="button"
                          onClick={abrirModalCidades}
                          className="text-[#F8A902] hover:text-[#FBBF24] font-bold hover:underline cursor-pointer shrink-0"
                        >
                          Explorar por cidade
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Atalho 1-toque: Última Arena Visitada */}
          {ultimaArena && (
            <div className="mt-4 max-w-xl">
              <Link
                href={`/arena/${ultimaArena.id}`}
                className="card-fox-interactive bg-[#18191C] hover:border-[#F8A902] border border-[#2D3139] rounded-2xl p-3 flex items-center justify-between text-left group min-h-[52px]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#22242A] text-[#F8A902] flex items-center justify-center text-[11px] font-black tracking-wider border border-[#2D3139] shrink-0">
                    {getIniciais(ultimaArena.nome)}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9px] font-mono font-bold uppercase text-[#F8A902] tracking-wider block">
                      Continuar de onde parou
                    </span>
                    <h4 className="text-xs font-bold text-[#ECF0F5] truncate">
                      {ultimaArena.nome}
                    </h4>
                  </div>
                </div>
                <span className="text-xs font-bold text-[#ECF0F5] bg-[#22242A] border border-[#2D3139] px-3 py-1.5 rounded-xl group-hover:bg-[#F8A902] group-hover:border-[#F8A902] group-hover:text-[#0B0C0E] transition-all flex items-center gap-1 shrink-0">
                  <span>Entrar</span>
                  <IconArrowRight className="w-3 h-3" />
                </span>
              </Link>
            </div>
          )}
        </div>

        {/* LADO DIREITO — FOTOGRAFIA BEACH TENNIS + MOCKUP REPLAY */}
        <div
          className="lg:col-span-6 relative z-10 flex items-center justify-center min-w-0"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-8 rounded-full"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(248, 169, 2, 0.06) 0%, transparent 70%)',
            }}
          />

          {/* Elementos circulares e linhas de quadra atrás da composição (desktop/tablet) */}
          <svg
            className="hidden sm:block absolute -inset-6 w-[calc(100%+3rem)] h-[calc(100%+3rem)] pointer-events-none opacity-65"
            viewBox="0 0 500 500"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="265" cy="245" r="215" stroke="#2D3139" strokeWidth="1" />
            <circle
              cx="265"
              cy="245"
              r="185"
              stroke="#F8A902"
              strokeOpacity="0.22"
              strokeWidth="1.25"
              strokeDasharray="8 10"
            />
            <line x1="30" y1="420" x2="460" y2="80" stroke="#2D3139" strokeWidth="1" />
          </svg>

          <div className="relative w-full max-w-[540px]">
            {/* Moldura principal da fotografia (4:3 no mobile, border-radius 22px) */}
            <div
              className="relative aspect-[4/3] sm:aspect-[16/12] w-full rounded-[22px] sm:rounded-[28px] overflow-hidden border border-[#2D3139] bg-[#18191C] shadow-[0_18px_45px_-20px_rgba(0,0,0,0.8)] lg:transition-transform lg:duration-300 lg:ease-out"
              style={{
                transform: `translate3d(${parallax.x * 0.4}px, ${parallax.y * 0.4}px, 0)`,
              }}
            >
              <Image
                src="/images/hero-beach-tennis.jpg"
                alt="Jogador de Beach Tennis executando smash na quadra"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 540px"
                className="object-cover object-[55%_25%]"
              />
              {/* Gradiente sutil para leitura dos badges */}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0E]/65 via-transparent to-[#0B0C0E]/35 pointer-events-none" />

              {/* HUD superior de gravação com contraste garantido */}
              <div className="absolute top-3 left-3 right-3 sm:top-4 sm:left-4 sm:right-4 flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full bg-[#18191C]/92 backdrop-blur-md border border-[#2D3139] shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                  <span className="text-[9px] sm:text-[10px] font-mono font-bold tracking-wider uppercase text-[#ECF0F5]">
                    REC &bull; REPLAY 30S
                  </span>
                </div>
                <div className="px-2.5 py-1 rounded-full bg-[#0B0C0E]/88 backdrop-blur-md border border-[#2D3139] text-[9px] sm:text-[10px] font-mono font-bold text-[#ECF0F5] tracking-wider uppercase">
                  QUADRA 01
                </div>
              </div>

              {/* Cantoneira minimalista de câmera */}
              <div className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-l-2 border-[#F8A902]/85 rounded-bl-sm pointer-events-none" />
            </div>

            {/* Mockup de Smartphone sobreposto (tablet/desktop) */}
            <div
              className="hidden sm:block absolute -bottom-6 -right-3 md:-right-6 w-[184px] rounded-[26px] bg-[#18191C] p-2 border border-[#2D3139] shadow-[0_24px_48px_-14px_rgba(0,0,0,0.85)] lg:transition-transform lg:duration-300 lg:ease-out"
              style={{
                transform: `translate3d(${parallax.x * -0.65}px, ${parallax.y * -0.65}px, 0)`,
              }}
            >
              <div className="rounded-[20px] overflow-hidden bg-[#0B0C0E] relative aspect-[9/14] flex flex-col justify-between">
                <Image
                  src="/images/hero-beach-tennis.jpg"
                  alt="Preview do lance no smartphone"
                  fill
                  loading="lazy"
                  sizes="190px"
                  className="object-cover object-[72%_35%] opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0E] via-transparent to-[#0B0C0E]/55" />

                <div className="relative z-10 p-2.5 flex items-center justify-between">
                  <BrandLogo variant="wordmark" className="h-3.5 w-auto" />
                  <span className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F8A902] text-[#0B0C0E]">
                    HD
                  </span>
                </div>

                <div className="relative z-10 flex items-center justify-center">
                  <div className="w-9 h-9 rounded-full bg-[#F8A902] text-[#0B0C0E] flex items-center justify-center shadow-md">
                    <IconPlay className="w-4 h-4 ml-0.5" />
                  </div>
                </div>

                <div className="relative z-10 p-2.5 space-y-2">
                  <div className="space-y-1">
                    <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                      <div className="h-full w-2/3 bg-[#F8A902] rounded-full" />
                    </div>
                    <div className="flex justify-between text-[8px] font-mono text-white/80">
                      <span>00:18</span>
                      <span>00:30</span>
                    </div>
                  </div>
                  <div className="w-full py-1.5 rounded-lg bg-[#22242A] border border-[#2D3139] text-[#ECF0F5] text-[9px] font-extrabold uppercase tracking-wider flex items-center justify-center gap-1">
                    <IconDownload className="w-3 h-3 text-[#F8A902]" />
                    <span>Baixar Lance</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
