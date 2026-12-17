'use client';

import React from 'react';
import CustomSelect from '@/components/CustomSelect';
import { IconX } from '@/components/icons';

const SORT_OPTIONS = [
  { value: 'alertas_primeiro', label: 'Ordenar: Alertas primeiro' },
  { value: 'nome_asc', label: 'Ordenar: Nome (A–Z)' },
  { value: 'criado_desc', label: 'Ordenar: Mais recentes' },
];

const PAGE_SIZE_OPTIONS = [
  { value: '12', label: '12 / página' },
  { value: '15', label: '15 / página' },
  { value: '20', label: '20 / página' },
  { value: '50', label: '50 / página' },
];

export default function NocFilterBar({
  buscaArena,
  onChangeBusca,
  filtroSaude,
  onChangeFiltro,
  contagensFiltro,
  ordenacao,
  onChangeOrdenacao,
  pageSize,
  onChangePageSize,
  temItensNaPagina,
  todasExpandidas,
  onAlternarTodas,
  carregandoLista,
}) {
  const chips = [
    {
      id: 'todas',
      label: `Todas (${contagensFiltro?.todas ?? 0})`,
      corAtiva: 'bg-zinc-100 text-zinc-950 border-zinc-100',
    },
    {
      id: 'alertas',
      label: `Com Alertas (${contagensFiltro?.alertas ?? 0})`,
      corAtiva: 'bg-red-500/20 text-red-300 border-red-500/45',
    },
    {
      id: 'online',
      label: `100% Online (${contagensFiltro?.online ?? 0})`,
      corAtiva: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45',
    },
    {
      id: 'desatualizadas',
      label: `OTA Desat. (${contagensFiltro?.desatualizadas ?? 0})`,
      corAtiva: 'bg-amber-500/20 text-amber-300 border-amber-500/45',
    },
    {
      id: 'sem_totem',
      label: `Sem Totem (${contagensFiltro?.sem_totem ?? 0})`,
      corAtiva: 'bg-sky-500/20 text-sky-300 border-sky-500/45',
    },
    {
      id: 'pausadas',
      label: `Pausadas (${contagensFiltro?.pausadas ?? 0})`,
      corAtiva: 'bg-zinc-700 text-white border-zinc-600',
    },
  ];

  return (
    <div className="p-4 sm:p-5 border-b border-zinc-800 space-y-3.5 bg-zinc-900/80">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* CAMPO DE BUSCA */}
        <div className="relative flex-1 max-w-xl">
          <svg
            className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35M11 19a8 8 0 100-16 8 8 0 000 16z"
            />
          </svg>
          <input
            type="text"
            value={buscaArena}
            onChange={(e) => onChangeBusca(e.target.value)}
            placeholder="Buscar arena, cidade, UF, gestor, e-mail, telefone ou host_id..."
            aria-label="Buscar arenas"
            className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 transition-colors"
          />
          {buscaArena && (
            <button
              type="button"
              onClick={() => onChangeBusca('')}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1 rounded-md cursor-pointer"
            >
              <IconX className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* ORDENAÇÃO, TAMANHO DE PÁGINA E EXPANDIR */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-52">
            <CustomSelect
              theme="dark"
              value={ordenacao}
              onChange={onChangeOrdenacao}
              ariaLabel="Ordenar arenas"
              options={SORT_OPTIONS}
              buttonClassName="py-2 min-h-[38px]"
            />
          </div>

          <div className="w-32">
            <CustomSelect
              theme="dark"
              value={String(pageSize)}
              onChange={(val) => onChangePageSize(Number(val) || 15)}
              ariaLabel="Arenas por página"
              options={PAGE_SIZE_OPTIONS}
              buttonClassName="py-2 min-h-[38px]"
            />
          </div>

          {temItensNaPagina && (
            <button
              type="button"
              onClick={onAlternarTodas}
              className="px-3 py-2 min-h-[38px] rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-zinc-300 whitespace-nowrap cursor-pointer transition-colors"
            >
              {todasExpandidas ? 'Recolher página' : 'Expandir página'}
            </button>
          )}
        </div>
      </div>

      {/* CHIPS DE FILTRO RÁPIDO */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => onChangeFiltro(chip.id)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap transition-all cursor-pointer ${
                filtroSaude === chip.id
                  ? chip.corAtiva
                  : 'bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {carregandoLista && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-400 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping" />
            Sincronizando...
          </span>
        )}
      </div>
    </div>
  );
}
