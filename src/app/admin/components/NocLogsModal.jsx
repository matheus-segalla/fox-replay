'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { fetchComToken } from '@/lib/apiClient';
import { IconX, IconRefresh, IconTrash } from '@/components/icons';

const NIVEL_STYLE = {
  error: 'bg-red-500/15 text-red-400 border-red-500/30',
  warn: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  info: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
};

const ACOES_TERMINAL = [
  { id: 'status', label: 'Status / Saúde', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'logs', label: 'Ver Logs (60 linhas)', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'test_camera', label: 'Testar Câmera', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'diag_network', label: 'Diagnóstico Rede', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
  { id: 'restart_camera', label: 'Reiniciar Câmera', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'reconnect_wifi', label: 'Reconectar Wi-Fi', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'clear_offline_queue', label: 'Limpar Fila Offline', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
  { id: 'update_totem', label: 'Atualizar Código (OTA)', cls: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30' },
  { id: 'restart_service', label: 'Reiniciar Serviço', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
  { id: 'reboot', label: 'Reiniciar Pi', cls: 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30' },
];

const CMD_STATUS_BADGE = {
  pending: 'bg-zinc-700 text-zinc-200',
  running: 'bg-amber-500/20 text-amber-300',
  completed: 'bg-emerald-500/20 text-emerald-300',
  failed: 'bg-red-500/20 text-red-300',
};

export default function NocLogsModal({
  dispLogs,
  abaInicial = 'logs',
  onClose,
  logs,
  carregando,
  aviso,
  limpando,
  onRecarregar,
  onLimpar,
  onRequestConfirm,
}) {
  const [abaOverride, setAbaOverride] = useState(null);
  const abaAtiva = abaOverride || abaInicial;
  const [comandos, setComandos] = useState([]);
  const [carregandoCmds, setCarregandoCmds] = useState(false);
  const [enviandoCmd, setEnviandoCmd] = useState(null);
  const [erroCmd, setErroCmd] = useState(null);

  const dispId = dispLogs?.id;

  const handleFechar = () => {
    setAbaOverride(null);
    onClose();
  };

  const carregarComandos = useCallback(async ({ signal } = {}) => {
    if (!dispId) return;
    setCarregandoCmds(true);
    try {
      const data = await fetchComToken(
        `/api/admin/dispositivos/commands?dispositivoId=${encodeURIComponent(dispId)}`,
        { cache: 'no-store', signal }
      );
      setComandos(data?.commands || []);
      setErroCmd(
        data?.tabelaAusente ? 'Execute a migração V7 (totem_commands) no Supabase para usar o Terminal.' : null
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setErroCmd('Erro ao carregar histórico de comandos.');
    } finally {
      setCarregandoCmds(false);
    }
  }, [dispId]);

  useEffect(() => {
    if (!dispId || abaAtiva !== 'terminal') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      carregarComandos({ signal: controller.signal });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dispId, abaAtiva, carregarComandos]);

  const temComandoEmAndamento = comandos.some(
    (c) => c.status === 'pending' || c.status === 'running'
  );

  // Polling com backoff, AbortController, pausa em aba oculta e limite máximo
  useEffect(() => {
    if (!dispId || abaAtiva !== 'terminal' || !temComandoEmAndamento) return;

    let cancelado = false;
    let timerId = null;
    let activeController = null;
    let tentativas = 0;
    const MAX_TENTATIVAS = 30;

    const calcularAtrasoMs = (n) => {
      if (n <= 5) return 3000;
      if (n <= 15) return 5000;
      return 8000;
    };

    const agendar = () => {
      if (cancelado || (typeof document !== 'undefined' && document.hidden)) return;
      timerId = setTimeout(executarTick, calcularAtrasoMs(tentativas));
    };

    const executarTick = async () => {
      if (cancelado || (typeof document !== 'undefined' && document.hidden)) return;
      tentativas += 1;
      if (tentativas > MAX_TENTATIVAS) return;

      activeController = new AbortController();
      await carregarComandos({ signal: activeController.signal });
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
  }, [dispId, abaAtiva, temComandoEmAndamento, carregarComandos]);

  const executarComando = async (action) => {
    if (!dispLogs?.id) return;
    setEnviandoCmd(action);
    setErroCmd(null);
    try {
      const data = await fetchComToken('/api/admin/dispositivos/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dispositivo_id: dispLogs.id, action }),
      });

      if (data?.command) {
        setComandos((prev) => [data.command, ...prev]);
      }
    } catch (err) {
      setErroCmd(err?.message || 'Erro ao enviar comando.');
    } finally {
      setEnviandoCmd(null);
    }
  };

  const enviarComando = (action) => {
    if (!dispLogs?.id || enviandoCmd) return;

    if (action === 'reboot' && onRequestConfirm) {
      onRequestConfirm({
        titulo: 'Reiniciar Raspberry Pi',
        descricao: `Reiniciar agora o totem da quadra "${dispLogs.quadraNome || 'Totem'}"? A gravação será pausada durante o boot.`,
        confirmLabel: 'Reiniciar Pi',
        tone: 'danger',
        onConfirm: () => executarComando(action),
      });
      return;
    }

    if (action === 'clear_offline_queue' && onRequestConfirm) {
      onRequestConfirm({
        titulo: 'Limpar Fila Offline',
        descricao: `Apagar os vídeos pendentes na fila offline da quadra "${dispLogs.quadraNome || 'Totem'}"?`,
        confirmLabel: 'Limpar Fila',
        tone: 'warning',
        onConfirm: () => executarComando(action),
      });
      return;
    }

    executarComando(action);
  };

  if (!dispLogs) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={handleFechar}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-2xl max-h-[85dvh] flex flex-col shadow-2xl overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-zinc-800 pb-4 mb-3 shrink-0">
          <div className="min-w-0">
            <h3 className="font-black text-xs uppercase tracking-wider text-white truncate">
              NOC Totem &bull;{' '}
              <span className="text-amber-400">{dispLogs.quadraNome || 'Totem'}</span>
            </h3>
            <p className="text-[11px] text-zinc-400 font-mono truncate">
              Token (...{dispLogs.token_sufixo || 'revogado'})
              {' '}&bull; Daemon:{' '}
              <span className="text-emerald-400">
                {dispLogs.daemon_version ? `v${dispLogs.daemon_version}` : 'pré-OTA'}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={abaAtiva === 'logs' ? onRecarregar : carregarComandos}
              disabled={abaAtiva === 'logs' ? carregando : carregandoCmds}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <IconRefresh
                className={`w-3.5 h-3.5 ${(abaAtiva === 'logs' ? carregando : carregandoCmds) ? 'animate-spin' : ''}`}
              />
              <span>Atualizar</span>
            </button>

            {abaAtiva === 'logs' && logs.length > 0 && (
              <button
                type="button"
                onClick={onLimpar}
                disabled={limpando}
                className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <IconTrash className="w-3.5 h-3.5" />
                <span>{limpando ? 'Limpando...' : 'Limpar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleFechar}
              aria-label="Fechar modal"
              className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer active:scale-95"
            >
              <IconX className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ABAS: LOGS | TERMINAL REMOTO */}
        <div className="flex gap-2 mb-3 shrink-0">
          <button
            type="button"
            onClick={() => setAbaOverride('logs')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              abaAtiva === 'logs'
                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
            }`}
          >
            Registros de Erro ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setAbaOverride('terminal')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              abaAtiva === 'terminal'
                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
            }`}
          >
            Terminal Remoto
          </button>
        </div>

        {abaAtiva === 'logs' ? (
          <>
            {aviso && (
              <div className="mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                {aviso}
              </div>
            )}

            <div className="overflow-y-auto space-y-2.5 flex-1 pr-1">
              {carregando ? (
                <p className="text-center text-xs text-zinc-400 py-10 animate-pulse">
                  Carregando histórico do totem...
                </p>
              ) : logs.length === 0 ? (
                <div className="text-center py-10 space-y-1.5">
                  <p className="text-xs font-bold text-zinc-300">Nenhum erro registrado</p>
                  <p className="text-[11px] text-zinc-500">
                    Quando o totem reportar falhas de câmera, upload, serial ou heartbeat, elas aparecerão aqui.
                  </p>
                </div>
              ) : (
                logs.map((item) => {
                  const nivelClass = NIVEL_STYLE[item.nivel] || NIVEL_STYLE.error;
                  const dataStr = item.criado_em
                    ? new Date(item.criado_em).toLocaleString('pt-BR')
                    : '';
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl bg-zinc-950/90 border border-zinc-800/80 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${nivelClass}`}
                          >
                            {item.nivel}
                          </span>
                          <span className="text-[10px] font-mono uppercase text-zinc-400 bg-zinc-900 px-2 py-0.5 rounded-md border border-zinc-800">
                            {item.categoria}
                          </span>
                        </div>
                        <span className="text-[11px] text-zinc-500 font-mono">{dataStr}</span>
                      </div>

                      <p className="text-xs text-zinc-100 leading-relaxed break-words">
                        {item.mensagem}
                      </p>

                      {item.detalhes && (
                        <pre className="text-[10px] font-mono text-zinc-400 bg-black/50 p-2 rounded-lg overflow-x-auto border border-zinc-800/60">
                          {JSON.stringify(item.detalhes, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-col flex-1 min-h-0 space-y-3">
            <div className="flex flex-wrap gap-1.5 shrink-0">
              {ACOES_TERMINAL.map((acao) => (
                <button
                  key={acao.id}
                  type="button"
                  disabled={Boolean(enviandoCmd)}
                  onClick={() => enviarComando(acao.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${acao.cls}`}
                >
                  {enviandoCmd === acao.id ? 'Enviando...' : acao.label}
                </button>
              ))}
            </div>

            {erroCmd && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 shrink-0">
                {erroCmd}
              </div>
            )}

            <div className="overflow-y-auto space-y-2.5 flex-1 pr-1">
              {carregandoCmds && comandos.length === 0 ? (
                <p className="text-center text-xs text-zinc-400 py-10 animate-pulse">
                  Carregando terminal remoto...
                </p>
              ) : comandos.length === 0 ? (
                <div className="text-center py-10 space-y-1.5">
                  <p className="text-xs font-bold text-zinc-300">Terminal Remoto Pronto</p>
                  <p className="text-[11px] text-zinc-500">
                    Clique em qualquer ação acima. O totem executa e responde em até ~20 segundos pelo heartbeat.
                  </p>
                </div>
              ) : (
                comandos.map((cmd) => (
                  <div
                    key={cmd.id}
                    className="p-3 rounded-2xl bg-black/70 border border-zinc-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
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
                      </div>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        {cmd.created_at ? new Date(cmd.created_at).toLocaleTimeString('pt-BR') : ''}
                      </span>
                    </div>

                    {cmd.output ? (
                      <pre className="text-[11px] font-mono text-zinc-200 whitespace-pre-wrap break-words bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 max-h-64 overflow-y-auto">
                        {cmd.output}
                      </pre>
                    ) : (
                      <p className="text-[11px] font-mono text-zinc-500 italic">
                        {cmd.status === 'failed'
                          ? 'Sem saída registrada.'
                          : 'Aguardando resposta do totem (até ~20s)...'}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
