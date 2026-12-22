'use client';

import React, { useState, useRef, useEffect } from 'react';
import NocQuadraCard from './NocQuadraCard';
import {
  agruparQuadrasPorHost,
  analisarSaudeArena,
  formatarHostCurto,
  limparTelefoneWhatsapp,
} from './nocHelpers';

const SEVERIDADE_BARRA = {
  critico: 'bg-red-500',
  atencao: 'bg-amber-400',
  ok: 'bg-emerald-500',
  pausada: 'bg-zinc-600',
  neutro: 'bg-zinc-700',
};

export default function NocArenaRow({
  arena,
  expandida,
  onAlternarExpandir,
  latestTotemRelease,
  pausandoArenaId,
  excluindoArenaId,
  rotacionandoDispId,
  desvinculandoDispId,
  onAbrirDashboard,
  onAbrirFeed,
  onEditarArena,
  onAlternarPausa,
  onExcluirArena,
  onAbrirPareamentoArena,
  onGerenciarToken,
  onAbrirLogs,
  onAbrirTerminal,
  onEditarRtsp,
  onDesvincular,
  onCopiarTexto,
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuAberto) return;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuAberto(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuAberto(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuAberto]);

  const limiteQuadras = arena.limite_quadras || 2;
  const quadrasLista = arena.quadras || [];
  const totalQuadrasArena = quadrasLista.length;
  const pausada = arena.ativa === false;
  const saudeArena = analisarSaudeArena(arena, latestTotemRelease);
  const whatsappLimpo = limparTelefoneWhatsapp(arena.gestor_telefone);
  const agrupamentoHost = expandida ? agruparQuadrasPorHost(quadrasLista) : null;

  const corBarra = SEVERIDADE_BARRA[saudeArena.severidade] || SEVERIDADE_BARRA.neutro;

  return (
    <div className="relative pl-1 hover:bg-zinc-900/40 transition-colors">
      {/* FAIXA LATERAL DE SEVERIDADE */}
      <div className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${corBarra}`} />

      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
          {/* BLOCO ESQUERDO: TÍTULO + STATUS + METADADOS LIMPOS */}
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onAlternarExpandir(arena.id)}
                aria-expanded={expandida}
                className="flex items-center gap-2 text-left group cursor-pointer min-w-0"
              >
                <svg
                  className={`w-4 h-4 text-zinc-500 group-hover:text-amber-400 transition-transform duration-200 shrink-0 ${
                    expandida ? 'rotate-180 text-amber-400' : ''
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
                <h3 className="text-sm sm:text-base font-black text-white uppercase group-hover:text-amber-400 transition-colors truncate">
                  {arena.nome}
                </h3>
              </button>

              {/* STATUS CONSOLIDADO (1 PILL PRINCIPAL) */}
              {pausada ? (
                <span className="text-[10px] font-mono font-bold uppercase bg-zinc-800 text-zinc-300 border border-zinc-700 px-2 py-0.5 rounded-md">
                  Pausada
                </span>
              ) : totalQuadrasArena === 0 ? (
                <span className="text-[10px] font-mono font-bold bg-zinc-900 text-zinc-400 border border-zinc-800 px-2 py-0.5 rounded-md">
                  Sem quadras
                </span>
              ) : (
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                    saudeArena.cameraOff > 0 || saudeArena.offline > 0
                      ? 'bg-red-500/15 text-red-300 border-red-500/35'
                      : saudeArena.filaOffline > 0 || saudeArena.semTotem > 0
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  }`}
                >
                  {saudeArena.online}/{totalQuadrasArena} Online
                  {saudeArena.cameraOff > 0 ? ` · ${saudeArena.cameraOff} Câm Off` : ''}
                  {saudeArena.offline > 0 ? ` · ${saudeArena.offline} Off` : ''}
                  {saudeArena.filaOffline > 0 ? ` · ${saudeArena.filaOffline} fila` : ''}
                </span>
              )}

              {saudeArena.desatualizados > 0 && !pausada && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border bg-amber-500/10 text-amber-300 border-amber-500/30">
                  {saudeArena.desatualizados} OTA
                </span>
              )}

              {saudeArena.hostsMultiCanal > 0 && (
                <span
                  title={`${saudeArena.hostsUnicos} Raspberry Pi(s) identificado(s) nesta arena`}
                  className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border bg-sky-500/10 text-sky-300 border-sky-500/25"
                >
                  {saudeArena.hostsUnicos === 1
                    ? '1 Pi Multi-Canal'
                    : `${saudeArena.hostsUnicos} Pis`}
                </span>
              )}
            </div>

            {/* LINHA 2: METADADOS TIPOGRÁFICOS + CONTATO DO GESTOR */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-6 text-[11px] text-zinc-400">
              <span>
                {arena.cidade || 'Sem cidade'}
                {arena.estado ? `/${arena.estado}` : ''}
              </span>
              <span className="text-zinc-700">·</span>
              <span className="text-amber-400/90 font-mono text-[10px] font-bold">
                Cota {totalQuadrasArena}/{limiteQuadras}
              </span>
              <span className="text-zinc-700">·</span>
              <span>{arena.plano_nome || 'Plano Padrão'}</span>

              {arena.gestor_nome && (
                <>
                  <span className="text-zinc-700">·</span>
                  <span>
                    Gestor: <strong className="text-zinc-200 font-semibold">{arena.gestor_nome}</strong>
                  </span>
                </>
              )}

              {arena.gestor_email && (
                <button
                  type="button"
                  onClick={() => onCopiarTexto(arena.gestor_email, `E-mail copiado: ${arena.gestor_email}`)}
                  title="Clique para copiar o e-mail do gestor"
                  className="inline-flex items-center gap-1 text-zinc-300 hover:text-amber-400 font-mono text-[10px] bg-zinc-950/70 border border-zinc-800/80 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                >
                  <span>{arena.gestor_email}</span>
                </button>
              )}

              {arena.gestor_telefone ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onCopiarTexto(arena.gestor_telefone, `Telefone copiado: ${arena.gestor_telefone}`)
                    }
                    title="Clique para copiar o telefone"
                    className="text-zinc-300 hover:text-white font-mono text-[10px] bg-zinc-950/70 border border-zinc-800/80 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                  >
                    {arena.gestor_telefone}
                  </button>
                  {whatsappLimpo && (
                    <a
                      href={`https://api.whatsapp.com/send?phone=${whatsappLimpo}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-md transition-colors"
                    >
                      WhatsApp ↗
                    </a>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onEditarArena(arena)}
                  className="text-[10px] text-zinc-500 hover:text-amber-400 underline cursor-pointer"
                >
                  + Telefone
                </button>
              )}
            </div>
          </div>

          {/* AÇÕES PRINCIPAIS + MENU CONTEXTUAL */}
          <div className="flex items-center gap-2 shrink-0 pl-6 lg:pl-0">
            <button
              type="button"
              onClick={() => onAbrirDashboard(arena.id)}
              className="text-xs font-bold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
            >
              Dashboard ➔
            </button>
            <button
              type="button"
              onClick={() => onEditarArena(arena)}
              className="text-xs font-semibold text-zinc-300 hover:text-white bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
            >
              Editar
            </button>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuAberto((prev) => !prev)}
                aria-label={`Mais ações de ${arena.nome}`}
                aria-expanded={menuAberto}
                className="w-8 h-8 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-sm font-black cursor-pointer transition-colors"
              >
                ⋯
              </button>

              {menuAberto && (
                <div className="absolute right-0 top-10 z-30 w-48 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl p-1.5 space-y-1 animate-fadeIn">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuAberto(false);
                      onAbrirFeed(arena.id);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                  >
                    Abrir Feed Público ↗
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuAberto(false);
                      onAbrirPareamentoArena(arena.id, quadrasLista[0]?.id || '');
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-400 hover:bg-zinc-800 cursor-pointer"
                  >
                    Vincular Totem aqui
                  </button>
                  <div className="border-t border-zinc-800 pt-1 space-y-1">
                    <button
                      type="button"
                      disabled={pausandoArenaId === arena.id}
                      onClick={() => {
                        setMenuAberto(false);
                        onAlternarPausa(arena);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                        pausada
                          ? 'text-emerald-400 hover:bg-emerald-500/15'
                          : 'text-red-400 hover:bg-red-500/15'
                      }`}
                    >
                      {pausandoArenaId === arena.id
                        ? pausada
                          ? 'Reativando...'
                          : 'Pausando...'
                        : pausada
                        ? 'Reativar Arena'
                        : 'Pausar Arena'}
                    </button>
                    {onExcluirArena && (
                      <button
                        type="button"
                        disabled={excluindoArenaId === arena.id}
                        onClick={() => {
                          setMenuAberto(false);
                          onExcluirArena(arena);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-400 hover:bg-red-500/15 cursor-pointer disabled:opacity-50"
                      >
                        {excluindoArenaId === arena.id ? 'Excluindo...' : 'Excluir Arena'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ACORDEÃO DE QUADRAS & HARDWARE */}
        {expandida && quadrasLista.length === 0 && (
          <div className="pt-2 pl-0 sm:pl-6 animate-fadeIn">
            <div className="p-4 rounded-2xl bg-zinc-950/40 border border-dashed border-zinc-800 text-center text-xs text-zinc-500">
              Nenhuma quadra cadastrada ainda. Use &quot;Dashboard&quot; ou aguarde o gestor nomear as quadras.
            </div>
          </div>
        )}

        {expandida && quadrasLista.length > 0 && !agrupamentoHost?.modoAgrupado && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 pl-0 sm:pl-6 animate-fadeIn">
            {quadrasLista.map((quadra) => (
              <NocQuadraCard
                key={quadra.id}
                quadra={quadra}
                arenaId={arena.id}
                omitHostInBadge={false}
                latestTotemRelease={latestTotemRelease}
                rotacionandoDispId={rotacionandoDispId}
                desvinculandoDispId={desvinculandoDispId}
                onGerenciarToken={onGerenciarToken}
                onAbrirLogs={onAbrirLogs}
                onAbrirTerminal={onAbrirTerminal}
                onEditarRtsp={onEditarRtsp}
                onDesvincular={onDesvincular}
                onAbrirPareamento={onAbrirPareamentoArena}
              />
            ))}
          </div>
        )}

        {expandida && quadrasLista.length > 0 && agrupamentoHost?.modoAgrupado && (
          <div className="space-y-3 pt-2 pl-0 sm:pl-6 animate-fadeIn">
            {agrupamentoHost.gruposMulti.map((grupo) => (
              <div
                key={grupo.hostId}
                className="p-3 rounded-2xl bg-zinc-950/50 border border-zinc-800/90 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onCopiarTexto(grupo.hostId, `Host ID copiado: ${grupo.hostId}`)}
                      title={`Clique para copiar: ${grupo.hostId}`}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 px-2.5 py-0.5 rounded-lg transition-colors cursor-pointer"
                    >
                      <span>Raspberry Pi</span>
                      <span className="text-zinc-500">·</span>
                      <span>{formatarHostCurto(grupo.hostId)}</span>
                    </button>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {grupo.quadras.length} canais compartilhando este host
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {grupo.quadras[0]?.dispositivos?.[0] && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onAbrirTerminal(
                              grupo.quadras[0].dispositivos[0],
                              `Host ${formatarHostCurto(grupo.hostId)}`,
                              { action: 'self_heal', payload: {} }
                            )
                          }
                          className="text-[10px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                        >
                          ⚡ Auto-Fix
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAbrirTerminal(
                              grupo.quadras[0].dispositivos[0],
                              `Host ${formatarHostCurto(grupo.hostId)}`
                            )
                          }
                          className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700 px-2 py-0.5 rounded-md cursor-pointer transition-colors"
                        >
                          Terminal Pi
                        </button>
                      </>
                    )}
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                        grupo.alertas > 0
                          ? 'bg-red-500/10 text-red-300 border-red-500/30'
                          : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                      }`}
                    >
                      {grupo.online}/{grupo.quadras.length} Online
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {grupo.quadras.map((quadra) => (
                    <NocQuadraCard
                      key={quadra.id}
                      quadra={quadra}
                      arenaId={arena.id}
                      omitHostInBadge={true}
                      latestTotemRelease={latestTotemRelease}
                      rotacionandoDispId={rotacionandoDispId}
                      desvinculandoDispId={desvinculandoDispId}
                      onGerenciarToken={onGerenciarToken}
                      onAbrirLogs={onAbrirLogs}
                      onAbrirTerminal={onAbrirTerminal}
                      onEditarRtsp={onEditarRtsp}
                      onDesvincular={onDesvincular}
                      onAbrirPareamento={onAbrirPareamentoArena}
                    />
                  ))}
                </div>
              </div>
            ))}

            {agrupamentoHost.individuais.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 px-1 block">
                  Quadras individuais / Outros totens
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {agrupamentoHost.individuais.map((quadra) => (
                    <NocQuadraCard
                      key={quadra.id}
                      quadra={quadra}
                      arenaId={arena.id}
                      omitHostInBadge={false}
                      latestTotemRelease={latestTotemRelease}
                      rotacionandoDispId={rotacionandoDispId}
                      desvinculandoDispId={desvinculandoDispId}
                      onGerenciarToken={onGerenciarToken}
                      onAbrirLogs={onAbrirLogs}
                      onAbrirTerminal={onAbrirTerminal}
                      onEditarRtsp={onEditarRtsp}
                      onDesvincular={onDesvincular}
                      onAbrirPareamento={onAbrirPareamentoArena}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
