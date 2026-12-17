'use client';

import React from 'react';

export default function NocKpiStrip({
  resumoGlobal,
  totalReplays,
  filtroSaude,
  onSelecionarFiltro,
  onAbrirFrota,
}) {
  const arenasComAlerta = resumoGlobal?.arenasComAlerta || 0;
  const totensOnline = resumoGlobal?.totensOnline || 0;
  const totensTotal = resumoGlobal?.totensTotal || 0;
  const totensDesatualizados = resumoGlobal?.totensDesatualizados || 0;
  const totalArenas = resumoGlobal?.totalArenas || 0;
  const arenasAtivas = resumoGlobal?.arenasAtivas || 0;
  const arenasPausadas = resumoGlobal?.arenasPausadas || 0;
  const quadrasTotal = resumoGlobal?.quadrasTotal || 0;
  const filaOfflineTotal = resumoGlobal?.filaOfflineTotal || 0;

  const pctOnline = totensTotal > 0 ? Math.round((totensOnline / totensTotal) * 100) : 100;

  const cards = [
    {
      id: 'alertas',
      titulo: 'Arenas em Alerta',
      valor: arenasComAlerta,
      sub:
        arenasComAlerta > 0
          ? `${resumoGlobal?.totensCameraOff || 0} câm off · ${resumoGlobal?.totensOffline || 0} off${filaOfflineTotal > 0 ? ` · ${filaOfflineTotal} fila` : ''}`
          : 'Nenhum incidente ativo',
      ativo: filtroSaude === 'alertas',
      destaque:
        arenasComAlerta > 0
          ? 'border-red-500/40 bg-red-500/[0.06] hover:border-red-500/60'
          : 'border-zinc-800 bg-zinc-900/75 hover:border-zinc-700',
      corValor: arenasComAlerta > 0 ? 'text-red-400' : 'text-emerald-400',
      onClick: () => onSelecionarFiltro(filtroSaude === 'alertas' ? 'todas' : 'alertas'),
    },
    {
      id: 'online',
      titulo: 'Totens Online',
      valor: `${totensOnline}`,
      sufixo: `/ ${totensTotal}`,
      sub: `${pctOnline}% operando · ${quadrasTotal} quadra(s)`,
      ativo: filtroSaude === 'online',
      destaque: 'border-zinc-800 bg-zinc-900/75 hover:border-emerald-500/40',
      corValor: 'text-emerald-400',
      onClick: () => onSelecionarFiltro(filtroSaude === 'online' ? 'todas' : 'online'),
    },
    {
      id: 'todas',
      titulo: 'Arenas Parceiras',
      valor: totalArenas,
      sub: `${arenasAtivas} ativa(s) · ${arenasPausadas} pausada(s)`,
      ativo: filtroSaude === 'todas',
      destaque: 'border-zinc-800 bg-zinc-900/75 hover:border-zinc-700',
      corValor: 'text-white',
      onClick: () => onSelecionarFiltro('todas'),
    },
    {
      id: 'desatualizadas',
      titulo: 'OTA Pendente',
      valor: totensDesatualizados,
      sub:
        totensDesatualizados > 0
          ? 'Clique para filtrar ou abrir Frota'
          : 'Frota 100% atualizada',
      ativo: filtroSaude === 'desatualizadas',
      destaque:
        totensDesatualizados > 0
          ? 'border-amber-500/35 bg-amber-500/[0.05] hover:border-amber-500/55'
          : 'border-zinc-800 bg-zinc-900/75 hover:border-zinc-700',
      corValor: totensDesatualizados > 0 ? 'text-amber-400' : 'text-emerald-400',
      onClick: () =>
        totensDesatualizados > 0
          ? onSelecionarFiltro(filtroSaude === 'desatualizadas' ? 'todas' : 'desatualizadas')
          : onAbrirFrota(),
    },
    {
      id: 'replays',
      titulo: 'Replays na Nuvem',
      valor: (totalReplays || 0).toLocaleString('pt-BR'),
      sub: 'Vídeos ativos na rede',
      ativo: false,
      destaque: 'border-zinc-800 bg-zinc-900/75',
      corValor: 'text-amber-400',
      onClick: null,
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
      {cards.map((card) => {
        const Tag = card.onClick ? 'button' : 'div';
        return (
          <Tag
            key={card.id}
            type={card.onClick ? 'button' : undefined}
            onClick={card.onClick || undefined}
            className={`text-left rounded-2xl border p-4 transition-all space-y-1 ${card.destaque} ${
              card.onClick ? 'cursor-pointer active:scale-[0.99]' : ''
            } ${card.ativo ? 'ring-2 ring-amber-500/60 border-amber-500/50' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 truncate">
                {card.titulo}
              </span>
              {card.ativo && (
                <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Filtro
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className={`text-2xl sm:text-3xl font-black tracking-tight ${card.corValor}`}>
                {card.valor}
              </span>
              {card.sufixo && (
                <span className="text-xs font-mono text-zinc-500">{card.sufixo}</span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 truncate">{card.sub}</p>
          </Tag>
        );
      })}
    </div>
  );
}
