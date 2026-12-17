'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { fetchComToken } from '@/lib/apiClient';
import CustomSelect from '@/components/CustomSelect';
import { IconX, IconRefresh } from '@/components/icons';

const ACOES_FROTA = [
  { id: 'update_totem', label: 'Atualizar Código (OTA)', cls: 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/40' },
  { id: 'self_heal', label: 'Auto-Fix Tudo', cls: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30' },
  { id: 'status', label: 'Status / Saúde', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'test_camera', label: 'Testar Câmera', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'diag_network', label: 'Diagnóstico Rede', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'recover_network', label: 'Renovar Rede/DHCP', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'sync_clock', label: 'Sincronizar Relógio', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'flush_offline_queue', label: 'Reenviar Fila Offline', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'restart_camera', label: 'Reiniciar Câmera', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'rollback_ota', label: 'Rollback OTA', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
  { id: 'clear_offline_queue', label: 'Limpar Fila Offline', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'restart_service', label: 'Reiniciar Serviço', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
  { id: 'reboot', label: 'Reiniciar Pis', cls: 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30' },
];

const CMD_STATUS_BADGE = {
  pending: 'bg-zinc-700 text-zinc-200',
  running: 'bg-amber-500/20 text-amber-300',
  completed: 'bg-emerald-500/20 text-emerald-300',
  failed: 'bg-red-500/20 text-red-300',
};

export default function NocFleetModal({
  aberto,
  onClose,
  arenasOptions,
  latestTotemRelease,
  resumoGlobal,
  onAtualizado,
  onRequestConfirm,
}) {
  const [escopo, setEscopo] = useState('outdated'); // 'outdated' | 'all' | 'arena'
  const [arenaId, setArenaId] = useState('');
  const [onlyOnline, setOnlyOnline] = useState(true);
  const [enviandoAcao, setEnviandoAcao] = useState(null);
  const [mensagemLote, setMensagemLote] = useState(null);
  const [erroLote, setErroLote] = useState(null);
  const [comandosFrota, setComandosFrota] = useState([]);
  const [carregandoCmds, setCarregandoCmds] = useState(false);

  const carregarComandosFrota = useCallback(async ({ signal } = {}) => {
    setCarregandoCmds(true);
    try {
      const data = await fetchComToken('/api/admin/dispositivos/commands?scope=fleet', {
        cache: 'no-store',
        signal,
      });
      setComandosFrota(data?.commands || []);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setErroLote('Erro ao carregar histórico de comandos da frota.');
    } finally {
      setCarregandoCmds(false);
    }
  }, []);

  const arenaSelecionada = arenaId || arenasOptions?.[0]?.id || '';

  useEffect(() => {
    if (!aberto) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      carregarComandosFrota({ signal: controller.signal });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [aberto, carregarComandosFrota]);

  const temEmAndamento = comandosFrota.some(
    (c) => c.status === 'pending' || c.status === 'running'
  );

  useEffect(() => {
    if (!aberto || !temEmAndamento) return;

    let cancelado = false;
    let timerId = null;
    let activeController = null;
    let tentativas = 0;
    const MAX_TENTATIVAS = 30;

    const calcularAtrasoMs = (n) => (n <= 5 ? 3000 : n <= 15 ? 5000 : 8000);

    const agendar = () => {
      if (cancelado || (typeof document !== 'undefined' && document.hidden)) return;
      timerId = setTimeout(executarTick, calcularAtrasoMs(tentativas));
    };

    const executarTick = async () => {
      if (cancelado || (typeof document !== 'undefined' && document.hidden)) return;
      tentativas += 1;
      if (tentativas > MAX_TENTATIVAS) return;

      activeController = new AbortController();
      await carregarComandosFrota({ signal: activeController.signal });
      if (!cancelado) agendar();
    };

    const onVisibilityChange = () => {
      if (cancelado) return;
      if (document.hidden) {
        if (timerId) {
          clearTimeout(timerId);
          timerId = null;
        }
      } else if (!timerId) {
        agendar();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    agendar();

    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (timerId) clearTimeout(timerId);
      if (activeController) activeController.abort();
    };
  }, [aberto, temEmAndamento, carregarComandosFrota]);

  const executarLote = async (action, scopeUsado) => {
    setEnviandoAcao(action);
    setErroLote(null);
    setMensagemLote(null);

    try {
      const payload = {
        scope: scopeUsado,
        action,
        only_online: onlyOnline,
      };
      if (scopeUsado === 'arena') {
        payload.arena_id = arenaSelecionada;
      }

      const res = await fetchComToken('/api/admin/dispositivos/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const enq = res?.enqueued ?? 0;
      const skip = res?.skipped ?? 0;
      const total = res?.total_targets ?? 0;

      if (total === 0) {
        setMensagemLote('Nenhum totem encontrado para o filtro selecionado.');
      } else if (enq === 0 && skip > 0) {
        setMensagemLote(`Todos os ${skip} totem(ns) alvo já possuem "${action}" pendente na fila.`);
      } else {
        setMensagemLote(
          `Comando "${action}" enviado para ${enq} totem(ns)${skip > 0 ? ` (${skip} já estavam na fila)` : ''}.`
        );
      }

      await carregarComandosFrota();
      if (onAtualizado) onAtualizado();
    } catch (err) {
      setErroLote(err?.message || 'Falha ao disparar comando em lote.');
    } finally {
      setEnviandoAcao(null);
    }
  };

  const dispararLote = (action, overrideScope = null) => {
    if (enviandoAcao) return;
    const scopeUsado = overrideScope || escopo;

    const acoesCriticas = {
      reboot: {
        titulo: 'Confirmar Reboot em Lote',
        descricao:
          scopeUsado === 'all'
            ? 'Você está prestes a reiniciar TODOS os Raspberry Pis da frota. A gravação será interrompida temporariamente.'
            : 'Reiniciar os Raspberry Pis selecionados agora?',
        confirmLabel: 'Reiniciar Pis',
        tone: 'danger',
        confirmWord: scopeUsado === 'all' ? 'REBOOT' : null,
      },
      restart_service: {
        titulo: 'Reiniciar Serviço Fox Replay',
        descricao: 'Reiniciar o daemon foxreplay nos totens selecionados?',
        confirmLabel: 'Reiniciar Serviço',
        tone: 'warning',
        confirmWord: null,
      },
      clear_offline_queue: {
        titulo: 'Limpar Fila Offline em Lote',
        descricao:
          'Os vídeos ainda não enviados que estiverem na fila offline dos totens selecionados serão descartados permanentemente.',
        confirmLabel: 'Limpar Fila',
        tone: 'danger',
        confirmWord: scopeUsado === 'all' ? 'LIMPAR' : null,
      },
    };

    if (acoesCriticas[action] && onRequestConfirm) {
      const cfg = acoesCriticas[action];
      onRequestConfirm({
        ...cfg,
        detalhe: `Escopo: ${scopeUsado} · Somente online: ${onlyOnline ? 'Sim' : 'Não'}`,
        onConfirm: () => executarLote(action, scopeUsado),
      });
      return;
    }

    executarLote(action, scopeUsado);
  };

  if (!aberto) return null;

  const versaoOficial = latestTotemRelease?.version || '2.1.0';
  const shaCurto = latestTotemRelease?.sha256 ? latestTotemRelease.sha256.slice(0, 12) : 'n/a';
  const desatualizados = resumoGlobal?.totensDesatualizados || 0;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-3xl max-h-[88dvh] flex flex-col shadow-2xl overscroll-contain space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO */}
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-zinc-800 pb-4 shrink-0">
          <div>
            <h3 className="font-black text-xs uppercase tracking-wider text-white">
              Gestão de Frota &bull; <span className="text-emerald-400">OTA e Manutenção em Lote</span>
            </h3>
            <p className="text-[11px] text-zinc-400 font-mono">
              Release oficial do servidor: <span className="text-emerald-300 font-bold">v{versaoOficial}</span> ({shaCurto}) &bull;{' '}
              {resumoGlobal?.totensOnline || 0}/{resumoGlobal?.totensTotal || 0} online &bull;{' '}
              <span className={desatualizados > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                {desatualizados} desatualizado(s)
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => carregarComandosFrota()}
              disabled={carregandoCmds}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <IconRefresh className={`w-3.5 h-3.5 ${carregandoCmds ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal"
              className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer"
            >
              <IconX className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ATALHO PRINCIPAL DE ATUALIZAÇÃO OTA */}
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="space-y-0.5">
            <p className="text-xs font-black text-emerald-300 uppercase tracking-wide">
              Atualização Automática (OTA) sem SSH/Git
            </p>
            <p className="text-[11px] text-zinc-300">
              Baixa <code className="text-emerald-300">totem_fox.py</code> e <code className="text-emerald-300">display.html</code> com verificação SHA-256 + <code className="text-emerald-300">py_compile</code> antes de reiniciar.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(enviandoAcao)}
            onClick={() => dispararLote('update_totem', 'outdated')}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50 shrink-0"
          >
            {enviandoAcao === 'update_totem'
              ? 'Enfileirando...'
              : `Atualizar Desatualizados (${desatualizados})`}
          </button>
        </div>

        {/* SELETOR DE ESCOPO E AÇÕES EM LOTE */}
        <div className="p-4 rounded-2xl bg-zinc-950/80 border border-zinc-800 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'outdated', label: 'Apenas Desatualizados' },
                { id: 'all', label: 'Toda a Frota' },
                { id: 'arena', label: 'Arena Específica' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEscopo(opt.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition-all ${
                    escopo === opt.id
                      ? 'bg-amber-500 text-zinc-950 border-amber-400'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyOnline}
                onChange={(e) => setOnlyOnline(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>Somente totens online (&lt; 3 min)</span>
            </label>
          </div>

          {escopo === 'arena' && (
            <CustomSelect
              theme="dark"
              value={arenaSelecionada}
              onChange={(val) => setArenaId(val)}
              ariaLabel="Selecionar arena para comando em lote"
              options={(arenasOptions || []).map((a) => ({
                value: a.id,
                label: `${a.nome}${a.cidade ? ` (${a.cidade}${a.estado ? `/${a.estado}` : ''})` : ''}`,
              }))}
            />
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {ACOES_FROTA.map((acao) => (
              <button
                key={acao.id}
                type="button"
                disabled={Boolean(enviandoAcao)}
                onClick={() => dispararLote(acao.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${acao.cls}`}
              >
                {enviandoAcao === acao.id ? 'Enviando...' : acao.label}
              </button>
            ))}
          </div>

          {mensagemLote && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {mensagemLote}
            </div>
          )}
          {erroLote && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {erroLote}
            </div>
          )}
        </div>

        {/* HISTÓRICO GLOBAL DE COMANDOS DA FROTA */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            Últimos 30 comandos executados na frota
          </p>
          {carregandoCmds && comandosFrota.length === 0 ? (
            <p className="text-center text-xs text-zinc-400 py-8 animate-pulse">
              Carregando fila global...
            </p>
          ) : comandosFrota.length === 0 ? (
            <p className="text-center text-xs text-zinc-500 py-8">
              Nenhum comando remoto registrado ainda.
            </p>
          ) : (
            comandosFrota.map((cmd) => (
              <div
                key={cmd.id}
                className="p-3 rounded-2xl bg-black/60 border border-zinc-800 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono font-bold text-amber-400">
                      $ {cmd.action}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        CMD_STATUS_BADGE[cmd.status] || CMD_STATUS_BADGE.pending
                      }`}
                    >
                      {cmd.status}
                    </span>
                    <span className="text-[11px] text-zinc-300 font-semibold">
                      {cmd.arena_nome} &bull; {cmd.quadra_nome}
                    </span>
                  </div>
                  <span className="text-[10px] text-zinc-500 font-mono">
                    {cmd.created_at ? new Date(cmd.created_at).toLocaleTimeString('pt-BR') : ''}
                  </span>
                </div>

                {cmd.output ? (
                  <pre className="text-[11px] font-mono text-zinc-300 whitespace-pre-wrap break-words bg-zinc-950 p-2 rounded-xl border border-zinc-800/70 max-h-36 overflow-y-auto">
                    {cmd.output}
                  </pre>
                ) : (
                  <p className="text-[11px] font-mono text-zinc-500 italic">
                    {cmd.status === 'failed'
                      ? 'Sem saída registrada.'
                      : 'Aguardando execução no próximo heartbeat (até ~20s)...'}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
