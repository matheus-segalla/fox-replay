'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import ReplayThumbnail from '@/components/ReplayThumbnail';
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
      <path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196" />
      <path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

function IconCalendar({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
      <line x1="16" x2="16" y1="2" y2="6" />
      <line x1="8" x2="8" y1="2" y2="6" />
      <line x1="3" x2="21" y1="10" y2="10" />
    </svg>
  );
}

function formatarDataCurtaCard(dataObj, hojeStr, ontemStr) {
  if (!dataObj) return '';
  const ano = dataObj.getFullYear();
  const mes = String(dataObj.getMonth() + 1).padStart(2, '0');
  const dia = String(dataObj.getDate()).padStart(2, '0');
  const ymd = `${ano}-${mes}-${dia}`;
  if (ymd === hojeStr) return 'Hoje';
  if (ymd === ontemStr) return 'Ontem';
  return `${dia}/${mes}`;
}

const PASSOS_QR_CODE = [
  { numero: '1', texto: 'Aperte o botão na quadra' },
  { numero: '2', texto: 'Aguarde alguns segundos' },
  { numero: '3', texto: 'O replay aparece aqui' },
];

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
  quadraAtiva = 'todas',
  quadraSelecionadaNome = null,
  dataFiltro = '',
  hojeStr = '',
  ontemStr = '',
  dataFiltroLabel = 'Hoje',
  periodoFiltro = 'todos',
  horarioSelecionadoLabel = null,
  verTodasAsDatas,
  limparFiltrosEspecificos,
  recarregarReplays,
}) {
  const router = useRouter();
  const [abrindoReplayId, setAbrindoReplayId] = useState(null);

  const ehHoje = !dataFiltro || dataFiltro === hojeStr;
  const ehTodasDatas = dataFiltro === 'todas';
  const temQuadraEspecifica = quadraAtiva !== 'todas';
  const temHorarioEspecifico = periodoFiltro !== 'todos';

  const estadoVazio = (() => {
    if (temQuadraEspecifica || temHorarioEspecifico) {
      const partes = [];
      if (temQuadraEspecifica) {
        partes.push(`na quadra ${quadraSelecionadaNome || 'selecionada'}`);
      }
      if (temHorarioEspecifico && horarioSelecionadoLabel) {
        partes.push(`no horário ${horarioSelecionadoLabel}`);
      }
      if (!ehTodasDatas && dataFiltroLabel) {
        partes.push(ehHoje ? 'hoje' : `em ${dataFiltroLabel}`);
      }

      const contexto = partes.length > 0 ? ` (${partes.join(', ')})` : '';
      return {
        titulo: 'Nenhum lance para este filtro',
        descricao: `Não encontramos gravações${contexto}. Limpe os filtros ou amplie a seleção para ver os lances disponíveis.`,
        ctaLabel: 'Limpar filtros',
        ctaIcon: 'refresh',
        onCta: limparFiltrosEspecificos || redefinirFiltros,
      };
    }

    if (ehHoje) {
      return {
        titulo: 'Nenhum lance hoje ainda',
        descricao:
          'Ainda não há gravações de hoje para esta seleção. Confira datas anteriores ou aperte o botão na quadra para salvar o próximo lance.',
        ctaLabel: 'Ver todas as datas',
        ctaIcon: 'calendar',
        onCta: verTodasAsDatas || redefinirFiltros,
      };
    }

    if (!ehTodasDatas) {
      return {
        titulo: 'Nenhum lance para este filtro',
        descricao: `Não há gravações registradas em ${dataFiltroLabel}. Veja todas as datas disponíveis ou selecione outro dia no filtro acima.`,
        ctaLabel: 'Ver todas as datas',
        ctaIcon: 'calendar',
        onCta: verTodasAsDatas || redefinirFiltros,
      };
    }

    return {
      titulo: 'Nenhum lance gravado ainda',
      descricao:
        'Ainda não há gravações disponíveis nesta arena. Assim que alguém apertar o botão na quadra, o replay aparecerá aqui.',
      ctaLabel: 'Atualizar lances',
      ctaIcon: 'refresh',
      onCta: recarregarReplays || redefinirFiltros,
    };
  })();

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
        <div className="w-full bg-[#18191C]/60 border border-[#2D3139] rounded-2xl px-6 py-10 sm:py-12 text-center">
          <div className="max-w-md mx-auto space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#22242A] border border-[#2D3139] flex items-center justify-center text-[#9FA8B6]">
              <IconVideoOff className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-base sm:text-lg font-bold text-[#ECF0F5] tracking-tight">
                {estadoVazio.titulo}
              </h2>
              <p className="text-xs sm:text-sm text-[#9FA8B6] leading-relaxed">
                {estadoVazio.descricao}
              </p>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={estadoVazio.onCta}
                className="btn-fox-primary min-h-[44px] px-5 py-2.5 text-xs font-extrabold text-[#0B0C0E] bg-[#F8A902] hover:bg-[#FBBF24] rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {estadoVazio.ctaIcon === 'calendar' ? (
                  <IconCalendar className="w-4 h-4" />
                ) : (
                  <IconRefresh className="w-4 h-4" />
                )}
                <span>{estadoVazio.ctaLabel}</span>
              </button>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-[#2D3139]/70 max-w-2xl mx-auto">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 text-left sm:text-center">
              {PASSOS_QR_CODE.map((passo) => (
                <div
                  key={passo.numero}
                  className="flex sm:flex-col items-center gap-2.5 sm:gap-1.5 px-3 py-2 rounded-xl bg-[#0B0C0E]/40 border border-[#2D3139]/50"
                >
                  <span className="w-5 h-5 rounded-full bg-[#22242A] border border-[#2D3139] text-[10px] font-bold text-[#FBBF24] flex items-center justify-center shrink-0">
                    {passo.numero}
                  </span>
                  <span className="text-[11px] sm:text-xs font-medium text-[#9FA8B6]">
                    {passo.texto}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {replaysFiltrados.map((replay, idx) => {
            const dataLance = replay.criado_em ? new Date(replay.criado_em) : null;
            const horarioBase = dataLance
              ? dataLance.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
              : 'Recente';
            const dataCurta = ehTodasDatas && dataLance
              ? formatarDataCurtaCard(dataLance, hojeStr, ontemStr)
              : '';
            const horarioFormatado = dataCurta ? `${dataCurta} · ${horarioBase}` : horarioBase;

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
