'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { fetchComToken } from '@/lib/apiClient';
import { IconX, IconRefresh } from '@/components/icons';

const ACTION_BADGE = {
  'arena.create': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'arena.update': 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  'arena.pause': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'arena.reactivate': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'arena.delete': 'bg-red-500/20 text-red-300 border-red-500/40',
  'dispositivo.pair': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'dispositivo.update_rtsp': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'dispositivo.rotate_token': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'dispositivo.revoke_token': 'bg-red-500/15 text-red-300 border-red-500/30',
  'dispositivo.unlink': 'bg-red-500/15 text-red-300 border-red-500/30',
  'lgpd.delete_replay': 'bg-red-500/20 text-red-300 border-red-500/40',
};

export default function NocAuditModal({ aberto, onClose }) {
  const [logs, setLogs] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [tabelaAusente, setTabelaAusente] = useState(false);
  const [erro, setErro] = useState(null);

  const carregar = useCallback(async ({ signal } = {}) => {
    setCarregando(true);
    setErro(null);
    try {
      const data = await fetchComToken('/api/admin/audit?limit=50', {
        cache: 'no-store',
        signal,
      });
      setLogs(data?.logs || []);
      setTabelaAusente(Boolean(data?.tabelaAusente));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setErro(err?.message || 'Não foi possível carregar a auditoria.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (!aberto) return;
    const controller = new AbortController();
    const timer = setTimeout(() => carregar({ signal: controller.signal }), 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [aberto, carregar]);

  if (!aberto) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-3xl max-h-[85dvh] flex flex-col shadow-2xl overscroll-contain space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-zinc-800 pb-4 shrink-0">
          <div>
            <h3 className="font-black text-xs uppercase tracking-wider text-white">
              Trilha de Auditoria &bull; <span className="text-amber-400">Ações Críticas NOC</span>
            </h3>
            <p className="text-[11px] text-zinc-400">
              Registro imutável das últimas 50 operações administrativas e exclusões LGPD.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => carregar()}
              disabled={carregando}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <IconRefresh className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar auditoria"
              className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              <IconX className="w-4 h-4" />
            </button>
          </div>
        </div>

        {tabelaAusente && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 shrink-0">
            Execute a migração <code className="font-mono">017_noc_scalability_and_audit.sql</code> no Supabase para ativar a trilha de auditoria.
          </div>
        )}

        {erro && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 shrink-0">
            {erro}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
          {carregando && logs.length === 0 ? (
            <p className="text-center text-xs text-zinc-400 py-10 animate-pulse">
              Carregando trilha de auditoria...
            </p>
          ) : logs.length === 0 ? (
            <p className="text-center text-xs text-zinc-500 py-10">
              Nenhuma ação administrativa registrada ainda.
            </p>
          ) : (
            logs.map((item) => {
              const badgeCls =
                ACTION_BADGE[item.action] || 'bg-zinc-800 text-zinc-200 border-zinc-700';
              const metaKeys = item.metadata && typeof item.metadata === 'object' ? Object.keys(item.metadata) : [];
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl bg-zinc-950/90 border border-zinc-800/80 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${badgeCls}`}
                      >
                        {item.action}
                      </span>
                      <span className="text-[11px] text-zinc-300 font-mono">
                        {item.target_type}
                        {item.target_id ? ` · ${item.target_id.slice(0, 12)}` : ''}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-zinc-500">
                      {item.criado_em ? new Date(item.criado_em).toLocaleString('pt-BR') : ''}
                    </span>
                  </div>

                  <p className="text-[11px] text-zinc-400">
                    Operador: <span className="text-zinc-200 font-mono">{item.actor_email || 'sistema'}</span>
                  </p>

                  {metaKeys.length > 0 && (
                    <pre className="text-[10px] font-mono text-zinc-400 bg-black/40 p-2 rounded-lg overflow-x-auto border border-zinc-800/60">
                      {JSON.stringify(item.metadata)}
                    </pre>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
