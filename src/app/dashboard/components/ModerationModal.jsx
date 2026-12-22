'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import ReplayThumbnail from '@/components/ReplayThumbnail';
import { IconTrash } from '@/components/icons';

const QRCodeSVG = dynamic(
  () => import('qrcode.react').then((mod) => mod.QRCodeSVG),
  {
    ssr: false,
    loading: () => <div className="w-[84px] h-[84px] rounded bg-zinc-100 animate-pulse" />,
  }
);

const ITENS_POR_PAGINA = 10;

export default function ModerationModal({
  quadraSelecionada,
  onClose,
  filtroDiasModeracao,
  onMudarFiltroDias,
  carregandoReplays,
  carregandoMaisReplays = false,
  replaysQuadra,
  totalReplaysQuadra = 0,
  onCarregarMaisReplays,
  urlBaseSistema,
  excluindoReplayId,
  onExcluirReplay,
}) {
  const [estadoPaginacao, setEstadoPaginacao] = useState({ chave: '', pagina: 1 });
  const [qrAbertoId, setQrAbertoId] = useState(null);

  if (!quadraSelecionada) return null;

  const chaveContexto = `${quadraSelecionada.id}-${filtroDiasModeracao}`;
  const paginaAtual = estadoPaginacao.chave === chaveContexto ? estadoPaginacao.pagina : 1;
  const totalPaginas = Math.max(1, Math.ceil(replaysQuadra.length / ITENS_POR_PAGINA));
  const paginaSegura = Math.min(paginaAtual, totalPaginas);
  const inicio = (paginaSegura - 1) * ITENS_POR_PAGINA;
  const replaysPagina = replaysQuadra.slice(inicio, inicio + ITENS_POR_PAGINA);

  const irParaPagina = (novaPagina) => {
    const alvo = Math.max(1, Math.min(totalPaginas, novaPagina));
    setEstadoPaginacao({ chave: chaveContexto, pagina: alvo });
    setQrAbertoId(null);
  };

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 w-full max-w-2xl max-h-[85dvh] flex flex-col shadow-2xl overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-[#2D3139] pb-4 mb-4 shrink-0">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-[#ECF0F5]">
              Moderação de Gravações &bull;{' '}
              <span className="text-[#F8A902]">{quadraSelecionada.nome}</span>
            </h3>
            <p className="text-[11px] text-[#9FA8B6]">
              Visualize ou exclua permanentemente qualquer replay desta quadra (LGPD).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex bg-[#0B0C0E] border border-[#2D3139] p-0.5 rounded-lg text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setQrAbertoId(null);
                  onMudarFiltroDias('1');
                }}
                className={`px-3 py-1.5 rounded-md cursor-pointer min-h-[36px] active:scale-95 transition-all ${
                  filtroDiasModeracao === '1' ? 'bg-[#F8A902] text-[#0B0C0E] shadow-xs' : 'text-[#9FA8B6] hover:text-[#ECF0F5]'
                }`}
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() => {
                  setQrAbertoId(null);
                  onMudarFiltroDias('5');
                }}
                className={`px-3 py-1.5 rounded-md cursor-pointer min-h-[36px] active:scale-95 transition-all ${
                  filtroDiasModeracao === '5' ? 'bg-[#F8A902] text-[#0B0C0E] shadow-xs' : 'text-[#9FA8B6] hover:text-[#ECF0F5]'
                }`}
              >
                Últimos 5 dias
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal"
              className="w-9 h-9 rounded-xl bg-[#22242A] border border-[#2D3139] text-[#9FA8B6] hover:text-[#ECF0F5] flex items-center justify-center text-xs cursor-pointer active:scale-95"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="overflow-y-auto space-y-3 flex-1 pr-1">
          {carregandoReplays ? (
            <p className="text-center text-xs text-[#9FA8B6] py-10 animate-pulse">
              Carregando gravações...
            </p>
          ) : replaysQuadra.length === 0 ? (
            <p className="text-center text-xs text-[#9FA8B6] py-10">
              Nenhum replay encontrado neste período para esta quadra.
            </p>
          ) : (
            replaysPagina.map((replay) => {
              const dt = new Date(replay.criado_em);
              const dataStr = dt.toLocaleDateString('pt-BR');
              const horaStr = dt.toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const linkJogador = `${urlBaseSistema}/jogada?id=${replay.id}`;
              const qrVisivel = qrAbertoId === replay.id;

              return (
                <div
                  key={replay.id}
                  className="p-3 rounded-xl bg-[#0B0C0E] border border-[#2D3139] space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-24 aspect-video rounded-lg overflow-hidden bg-black shrink-0 border border-[#2D3139]">
                        <ReplayThumbnail
                          thumbnailUrl={replay.thumbnail_url}
                          alt={`Replay ${dataStr} ${horaStr}`}
                        />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-[#ECF0F5]">
                          {dataStr} às {horaStr}
                        </p>
                        <p className="text-[11px] text-[#9FA8B6]">
                          {replay.visualizacoes || 0} views &bull; {replay.downloads || 0} downloads
                        </p>
                        <a
                          href={linkJogador}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[#F8A902] hover:underline font-bold inline-block"
                        >
                          Abrir Página do Atleta ➔
                        </a>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setQrAbertoId(qrVisivel ? null : replay.id)}
                        className="px-3 py-2 rounded-xl bg-[#22242A] hover:bg-[#2D3139] border border-[#2D3139] text-[#ECF0F5] text-xs font-bold cursor-pointer"
                      >
                        {qrVisivel ? 'Ocultar QR' : 'Ver QR'}
                      </button>
                      <button
                        type="button"
                        disabled={excluindoReplayId === replay.id}
                        onClick={() => onExcluirReplay(replay)}
                        className="px-3 py-2 rounded-xl bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/30 text-[#F87171] text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Excluir vídeo permanentemente"
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                        <span>{excluindoReplayId === replay.id ? '...' : 'Excluir'}</span>
                      </button>
                    </div>
                  </div>

                  {qrVisivel && (
                    <div className="pt-2 border-t border-[#2D3139] flex items-center gap-3 animate-fadeIn">
                      <div className="bg-white p-2 rounded-xl border border-[#2D3139] shrink-0">
                        <QRCodeSVG value={linkJogador} size={84} />
                      </div>
                      <p className="text-[11px] text-[#9FA8B6] leading-relaxed">
                        Escaneie este QR Code para abrir o replay diretamente no celular do atleta.
                      </p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {!carregandoReplays && replaysQuadra.length < totalReplaysQuadra && onCarregarMaisReplays && (
          <div className="pt-3 mt-2 border-t border-[#2D3139] flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-[#9FA8B6] font-medium">
              Exibindo {replaysQuadra.length} de {totalReplaysQuadra} gravações
            </span>
            <button
              type="button"
              disabled={carregandoMaisReplays}
              onClick={onCarregarMaisReplays}
              className="px-3.5 py-2 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] disabled:opacity-50 text-[#0B0C0E] text-xs font-black uppercase tracking-wider cursor-pointer transition-all"
            >
              {carregandoMaisReplays ? 'Carregando...' : 'Carregar mais lances'}
            </button>
          </div>
        )}

        {!carregandoReplays && totalPaginas > 1 && (
          <div className="pt-3 mt-3 border-t border-[#2D3139] flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] text-[#9FA8B6] font-medium">
              Página {paginaSegura} de {totalPaginas} ({replaysQuadra.length}
              {totalReplaysQuadra > replaysQuadra.length ? ` de ${totalReplaysQuadra}` : ''} gravações)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={paginaSegura <= 1}
                onClick={() => irParaPagina(paginaSegura - 1)}
                className="px-3 py-1.5 rounded-lg bg-[#22242A] hover:bg-[#2D3139] disabled:opacity-40 text-xs font-bold text-[#ECF0F5] border border-[#2D3139] cursor-pointer"
              >
                ‹ Anterior
              </button>
              <button
                type="button"
                disabled={paginaSegura >= totalPaginas}
                onClick={() => irParaPagina(paginaSegura + 1)}
                className="px-3 py-1.5 rounded-lg bg-[#22242A] hover:bg-[#2D3139] disabled:opacity-40 text-xs font-bold text-[#ECF0F5] border border-[#2D3139] cursor-pointer"
              >
                Próxima ›
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
