'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import ReplayThumbnail from '@/components/ReplayThumbnail';
import BrandLogo from '@/components/BrandLogo';
import { IconPlay, IconRefresh } from '@/components/icons';

function IconClock({ className = 'w-3 h-3' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function IconVideoOff({ className = 'w-6 h-6' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="m16 16 5 3V5l-5 3" />
      <rect width="14" height="12" x="2" y="6" rx="2" />
    </svg>
  );
}

export default function ArenaReplaysGrid({
  feedTopRef,
  carregandoReplays,
  replaysFiltrados,
  redefinirFiltros,
  totalPaginas,
  paginaAtual,
  tamanhoPagina,
  totalReplays,
  paginasVisiveis,
  mudarPagina,
}) {
  const router = useRouter();
  const [abrindoReplayId, setAbrindoReplayId] = useState(null);

  return (
    <div ref={feedTopRef} className="space-y-5 scroll-mt-4">
      {carregandoReplays ? (
        <div
          aria-busy="true"
          aria-label="Carregando replays"
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
        >
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={`skeleton-${idx}`}
              className="bg-[#18191C] border border-[#2D3139] rounded-2xl overflow-hidden shadow-xs animate-pulse flex flex-col"
            >
              <div className="p-3.5 pb-2.5 flex justify-between items-center gap-2">
                <div className="h-5 w-24 rounded-full bg-[#22242A]" />
                <div className="h-4 w-14 rounded-md bg-[#22242A]" />
              </div>
              <div className="w-full aspect-video bg-[#22242A]" />
            </div>
          ))}
        </div>
      ) : replaysFiltrados.length === 0 ? (
        <div className="max-w-xl mx-auto bg-[#18191C] border-2 border-dashed border-[#2D3139] rounded-3xl p-10 text-center space-y-3 shadow-sm">
          <BrandLogo variant="shield" className="w-16 h-16 mx-auto opacity-85" />
          <h4 className="text-sm font-bold text-[#ECF0F5] uppercase tracking-wide">
            Nenhum lance gravado
          </h4>
          <p className="text-xs text-[#9FA8B6] font-medium max-w-xs mx-auto leading-relaxed">
            Não encontramos vídeos nesta quadra com o filtro selecionado. Tente selecionar &quot;Todos&quot; ou outra data.
          </p>
          <button
            onClick={redefinirFiltros}
            className="btn-fox-primary mt-2 min-h-[48px] px-5 py-2.5 text-xs font-extrabold text-[#0B0C0E] bg-[#F8A902] hover:bg-[#FBBF24] rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <IconRefresh className="w-3.5 h-3.5" />
            <span>Redefinir Filtros</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {replaysFiltrados.map((replay, idx) => {
            const dataLance = replay.criado_em ? new Date(replay.criado_em) : null;
            const horarioFormatado = dataLance
              ? dataLance.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
              : 'Recente';

            const nomeQuadra = replay.quadra_nome || replay.quadras?.nome || 'Quadra';

            const abrirLance = () => {
              setAbrindoReplayId(replay.id);
              router.push(`/jogada?id=${replay.id}`);
            };

            return (
              <div
                key={replay.id}
                role="button"
                tabIndex={0}
                style={{ animationDelay: `${Math.min(idx * 35, 280)}ms` }}
                onClick={abrirLance}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    abrirLance();
                  }
                }}
                className={`animate-card-enter card-fox-interactive bg-[#18191C] border rounded-2xl overflow-hidden shadow-md shadow-black/40 flex flex-col group cursor-pointer ${
                  abrindoReplayId === replay.id
                    ? 'border-[#F8A902] ring-2 ring-[#F8A902]/30 opacity-85'
                    : 'border-[#2D3139] hover:border-[#F8A902]'
                }`}
              >
                <div className="p-3.5 pb-2.5 flex justify-between items-center">
                  <span className="text-[10px] font-bold text-[#ECF0F5] bg-[#22242A] border border-[#2D3139] px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    {nomeQuadra}
                  </span>
                  <span className="text-xs font-bold text-[#C4CCD8] tracking-wide flex items-center gap-1">
                    <IconClock className="w-3 h-3 text-[#8A93A2]" />
                    <span>{horarioFormatado}</span>
                  </span>
                </div>

                <div className="w-full aspect-video bg-[#000000] relative overflow-hidden group">
                  <ReplayThumbnail
                    thumbnailUrl={replay.thumbnail_url}
                    alt={`Lance na ${nomeQuadra} às ${horarioFormatado}`}
                  />
                  <div className="absolute inset-0 bg-black/25 flex items-center justify-center transition-all group-hover:bg-black/10 pointer-events-none">
                    {abrindoReplayId === replay.id ? (
                      <div className="w-11 h-11 rounded-full bg-black/80 border border-[#F8A902] flex items-center justify-center">
                        <span className="w-5 h-5 border-2 border-[#F8A902] border-t-transparent rounded-full animate-spin" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#F8A902] text-[#0B0C0E] flex items-center justify-center pl-0.5 font-bold shadow-lg shadow-[#F8A902]/25 group-hover:scale-110 group-hover:bg-[#FBBF24] transition-all duration-200 ease-out">
                        <IconPlay className="w-5 h-5" />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!carregandoReplays && totalPaginas > 1 && (
        <div className="pt-3 flex flex-col items-center gap-2.5">
          <p className="text-[11px] text-[#9FA8B6] font-medium">
            Mostrando {(paginaAtual - 1) * tamanhoPagina + 1}–{Math.min(paginaAtual * tamanhoPagina, totalReplays)} de {totalReplays} lances
          </p>

          <nav aria-label="Paginação de lances" className="flex items-center gap-1.5 flex-wrap justify-center">
            <button
              type="button"
              disabled={paginaAtual <= 1}
              onClick={() => mudarPagina(paginaAtual - 1)}
              className="btn-fox-secondary min-h-[48px] min-w-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[#18191C] border border-[#2D3139] text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              ‹ Anterior
            </button>

            {paginasVisiveis.map((item, idx) =>
              item === '...' ? (
                <span key={`dots-${idx}`} className="px-1.5 text-xs text-[#8A93A2] font-bold select-none">
                  ...
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => mudarPagina(item)}
                  aria-current={paginaAtual === item ? 'page' : undefined}
                  className={`min-h-[48px] min-w-[44px] sm:min-h-[40px] px-3 rounded-xl text-xs font-bold cursor-pointer border ${
                    paginaAtual === item
                      ? 'btn-fox-primary bg-[#F8A902] text-[#0B0C0E] border-[#F8A902] shadow-xs'
                      : 'btn-fox-secondary bg-[#18191C] text-[#C4CCD8] border-[#2D3139] hover:bg-[#22242A] hover:text-[#ECF0F5]'
                  }`}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={paginaAtual >= totalPaginas}
              onClick={() => mudarPagina(paginaAtual + 1)}
              className="btn-fox-secondary min-h-[48px] min-w-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[#18191C] border border-[#2D3139] text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Próxima ›
            </button>
          </nav>
        </div>
      )}
    </div>
  );
}
