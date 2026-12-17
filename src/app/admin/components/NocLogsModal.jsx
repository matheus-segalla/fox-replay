'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { fetchComToken } from '@/lib/apiClient';
import { IconX, IconRefresh, IconTrash } from '@/components/icons';
import { avaliarSaudeTotem } from './nocHelpers';
import {
  CLI_SUGESTOES,
  diagnosticarDispositivo,
  diagnosticarTextoErro,
  interpretarPromptCli,
} from '@/lib/nocDiagnostics';

const NIVEL_STYLE = {
  error: 'bg-red-500/15 text-red-400 border-red-500/30',
  warn: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  info: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
};

const GRUPOS_ACOES = [
  {
    titulo: 'Diagnóstico',
    acoes: [
      { id: 'status', label: 'Saúde Completa', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'capture_snapshot', label: '📷 Foto Câmera', cls: 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/30' },
      { id: 'test_camera', label: 'Testar RTSP', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'scan_cameras', label: 'Escanear Câmeras', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'diag_network', label: 'Diag. Rede Cabeada', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'logs', payload: { source: 'daemon', lines: 80 }, label: 'Logs Serviço', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'logs', payload: { source: 'power', lines: 80 }, label: 'Logs Energia/Kernel', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'logs', payload: { source: 'network', lines: 80 }, label: 'Logs Rede', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
    ],
  },
  {
    titulo: 'Quadra & Fila',
    acoes: [
      { id: 'trigger_test_replay', label: '🎬 Replay Teste', cls: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30' },
      { id: 'restart_camera', label: 'Reiniciar Câmera', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'restart_kiosk', label: 'Reiniciar TV Kiosk', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'list_offline_queue', label: 'Ver Fila Offline', cls: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700' },
      { id: 'flush_offline_queue', label: 'Reenviar Fila Agora', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'retry_quarantine', label: 'Reprocessar Quarentena', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'clear_offline_queue', label: 'Limpar Fila Offline', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
    ],
  },
  {
    titulo: 'Rede & Sistema',
    acoes: [
      { id: 'recover_network', label: 'Renovar Ethernet/DHCP', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'sync_clock', label: 'Sincronizar Relógio', cls: 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30' },
      { id: 'update_totem', label: 'Atualizar OTA', cls: 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30' },
      { id: 'rollback_ota', label: 'Rollback OTA', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
      { id: 'restart_service', label: 'Reiniciar Serviço', cls: 'bg-orange-500/15 hover:bg-orange-500/25 text-orange-300 border-orange-500/30' },
      { id: 'reboot', label: 'Reiniciar Pi', cls: 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30' },
      { id: 'reset_channel_pairing', label: 'Resetar Pareamento', cls: 'bg-red-500/15 hover:bg-red-500/25 text-red-300 border-red-500/30' },
    ],
  },
];

const CMD_STATUS_BADGE = {
  pending: 'bg-zinc-700 text-zinc-200',
  running: 'bg-amber-500/20 text-amber-300',
  completed: 'bg-emerald-500/20 text-emerald-300',
  failed: 'bg-red-500/20 text-red-300',
  expired: 'bg-zinc-800 text-zinc-400',
  cancelled: 'bg-zinc-800 text-zinc-400',
};

function formatarTituloComando(cmd) {
  const p = cmd?.payload && typeof cmd.payload === 'object' ? cmd.payload : {};
  if (cmd.action === 'logs' && (p.source || p.lines)) {
    return `logs ${p.lines || 60} ${p.source || 'daemon'}`;
  }
  if (cmd.action === 'ping_host' && p.host) {
    return `ping ${p.host}`;
  }
  return cmd.action;
}

export default function NocLogsModal({
  dispLogs,
  abaInicial = 'logs',
  comandoInicial = null,
  onConsumirComandoInicial,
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
  const [fastPollAtivo, setFastPollAtivo] = useState(false);
  const [cliInput, setCliInput] = useState('');
  const [cliHistorico, setCliHistorico] = useState([]);
  const [cliHistIdx, setCliHistIdx] = useState(-1);
  const [cliAjuda, setCliAjuda] = useState(null);
  const cmdInicialExecutadoRef = useRef(false);

  const dispId = dispLogs?.id;

  const handleFechar = () => {
    setAbaOverride(null);
    setCliAjuda(null);
    setErroCmd(null);
    setFastPollAtivo(false);
    cmdInicialExecutadoRef.current = false;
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

  const ativarModoTempoReal = useCallback(async () => {
    if (!dispId) return;
    try {
      await fetchComToken('/api/admin/dispositivos/commands', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'fast_poll', dispositivo_id: dispId }),
      });
      setFastPollAtivo(true);
    } catch {
      // Best-effort
    }
  }, [dispId]);

  useEffect(() => {
    if (!dispId || abaAtiva !== 'terminal') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      carregarComandos({ signal: controller.signal });
      ativarModoTempoReal();
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [dispId, abaAtiva, carregarComandos, ativarModoTempoReal]);

  const temComandoEmAndamento = comandos.some(
    (c) => c.status === 'pending' || c.status === 'running'
  );

  // Polling com backoff mais responsivo (~2s no início por conta do Fast-Poll)
  useEffect(() => {
    if (!dispId || abaAtiva !== 'terminal' || !temComandoEmAndamento) return;

    let cancelado = false;
    let timerId = null;
    let activeController = null;
    let tentativas = 0;
    const MAX_TENTATIVAS = 45;

    const calcularAtrasoMs = (n) => {
      if (n <= 10) return 2000;
      if (n <= 25) return 3500;
      return 6000;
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

  const executarComando = useCallback(
    async (action, payload = {}) => {
      if (!dispId) return;
      setEnviandoCmd(action);
      setErroCmd(null);
      setCliAjuda(null);
      try {
        const data = await fetchComToken('/api/admin/dispositivos/commands', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dispositivo_id: dispId, action, payload }),
        });

        if (data?.command) {
          setComandos((prev) => [data.command, ...prev]);
          setFastPollAtivo(true);
        }
      } catch (err) {
        setErroCmd(err?.message || 'Erro ao enviar comando.');
      } finally {
        setEnviandoCmd(null);
      }
    },
    [dispId]
  );

  const enviarComando = useCallback(
    (action, payload = {}) => {
      if (!dispId || enviandoCmd) return;

      if (abaAtiva !== 'terminal') {
        setAbaOverride('terminal');
      }

      const confirmacoes = {
        reboot: {
          titulo: 'Reiniciar Raspberry Pi',
          descricao: `Reiniciar agora o totem da quadra "${dispLogs?.quadraNome || 'Totem'}"? A gravação será pausada durante o boot (~30s).`,
          confirmLabel: 'Reiniciar Pi',
          tone: 'danger',
        },
        clear_offline_queue: {
          titulo: 'Limpar Fila Offline',
          descricao: `Apagar os vídeos pendentes na fila offline da quadra "${dispLogs?.quadraNome || 'Totem'}"?`,
          confirmLabel: 'Limpar Fila',
          tone: 'warning',
        },
        rollback_ota: {
          titulo: 'Restaurar Versão Anterior (Rollback OTA)',
          descricao: `Reverter o código do totem "${dispLogs?.quadraNome || 'Totem'}" para o backup .bak anterior e reiniciar o serviço?`,
          confirmLabel: 'Fazer Rollback',
          tone: 'warning',
        },
        reset_channel_pairing: {
          titulo: 'Resetar Pareamento do Canal',
          descricao: `Remover o vínculo deste canal no Raspberry Pi "${dispLogs?.quadraNome || 'Totem'}" para gerar um novo código na tela?`,
          confirmLabel: 'Resetar Pareamento',
          tone: 'danger',
          confirmWord: 'RESETAR',
        },
      };

      if (confirmacoes[action] && onRequestConfirm) {
        onRequestConfirm({
          ...confirmacoes[action],
          onConfirm: () => executarComando(action, payload),
        });
        return;
      }

      executarComando(action, payload);
    },
    [dispId, dispLogs?.quadraNome, enviandoCmd, abaAtiva, onRequestConfirm, executarComando]
  );

  // Dispara automaticamente um comando inicial vindo do botão 1-clique do card/diagnóstico
  useEffect(() => {
    if (!dispId || !comandoInicial?.action || cmdInicialExecutadoRef.current) return;
    cmdInicialExecutadoRef.current = true;
    const { action, payload } = comandoInicial;
    const timer = setTimeout(() => {
      enviarComando(action, payload || {});
      if (onConsumirComandoInicial) onConsumirComandoInicial();
    }, 50);
    return () => clearTimeout(timer);
  }, [dispId, comandoInicial, enviarComando, onConsumirComandoInicial]);

  const cancelarComandoPendente = async (commandId) => {
    try {
      await fetchComToken('/api/admin/dispositivos/commands', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'cancel', command_id: commandId }),
      });
      setComandos((prev) =>
        prev.map((c) =>
          c.id === commandId
            ? { ...c, status: 'cancelled', output: 'Cancelado manualmente pelo operador no NOC.' }
            : c
        )
      );
    } catch (err) {
      setErroCmd(err?.message || 'Não foi possível cancelar o comando.');
    }
  };

  const handleSubmitCli = (e) => {
    e.preventDefault();
    const bruto = cliInput.trim();
    if (!bruto) return;

    setCliHistorico((prev) => [bruto, ...prev.filter((x) => x !== bruto)].slice(0, 25));
    setCliHistIdx(-1);

    const parsed = interpretarPromptCli(bruto);
    if (parsed.help) {
      setCliAjuda(parsed.text);
      setErroCmd(null);
      setCliInput('');
      return;
    }
    if (parsed.error) {
      setErroCmd(parsed.error);
      return;
    }

    setCliInput('');
    enviarComando(parsed.action, parsed.payload || {});
  };

  const handleCliKeyDown = (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cliHistorico.length === 0) return;
      const next = Math.min(cliHistIdx + 1, cliHistorico.length - 1);
      setCliHistIdx(next);
      setCliInput(cliHistorico[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cliHistIdx <= 0) {
        setCliHistIdx(-1);
        setCliInput('');
      } else {
        const next = cliHistIdx - 1;
        setCliHistIdx(next);
        setCliInput(cliHistorico[next]);
      }
    }
  };

  if (!dispLogs) return null;

  const saudeAtual = avaliarSaudeTotem(dispLogs);
  const diagAtivo = diagnosticarDispositivo(dispLogs, saudeAtual);

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeIn"
      onClick={handleFechar}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-5 sm:p-6 w-full max-w-4xl max-h-[90dvh] flex flex-col shadow-2xl overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO */}
        <div className="flex flex-wrap justify-between items-center gap-3 border-b border-zinc-800 pb-3.5 mb-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-black text-xs uppercase tracking-wider text-white truncate">
                NOC Totem &bull;{' '}
                <span className="text-amber-400">{dispLogs.quadraNome || 'Totem'}</span>
              </h3>
              {abaAtiva === 'terminal' && fastPollAtivo && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Modo Tempo Real (~2.5s)
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 font-mono truncate">
              Token (...{dispLogs.token_sufixo || 'revogado'})
              {' '}&bull; Daemon:{' '}
              <span className="text-emerald-400">
                {dispLogs.daemon_version ? `v${dispLogs.daemon_version}` : 'pré-OTA'}
              </span>
              {dispLogs.telemetria?.ip_local && (
                <> &bull; IP: <span className="text-zinc-200">{dispLogs.telemetria.ip_local}</span></>
              )}
              {dispLogs.telemetria?.eth_speed_mbps && (
                <> &bull; Link: <span className="text-zinc-200">{dispLogs.telemetria.eth_speed_mbps} Mbps</span></>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={abaAtiva === 'logs' ? onRecarregar : () => carregarComandos()}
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

        {/* BANNER DE DIAGNÓSTICO INTELIGENTE (1 FRASE + AÇÃO + PROMPT) */}
        {diagAtivo && (
          <div
            className={`mb-3 p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 ${
              diagAtivo.severidade === 'critico'
                ? 'bg-red-500/10 border-red-500/35 text-red-100'
                : 'bg-amber-500/10 border-amber-500/35 text-amber-100'
            }`}
          >
            <div className="space-y-0.5 text-xs leading-snug">
              <p>
                <strong className="uppercase text-amber-300 mr-1">O que pode ter ocorrido:</strong>
                {diagAtivo.resumo}
              </p>
              <p className="text-[11px] text-zinc-200">
                <strong className="text-white mr-1">Como resolver:</strong>
                {diagAtivo.acao}{' '}
                <code className="text-[10px] font-mono bg-black/50 text-emerald-300 px-1.5 py-0.5 rounded border border-zinc-800 ml-1">
                  $ {diagAtivo.prompt}
                </code>
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(enviandoCmd)}
              onClick={() => enviarComando(diagAtivo.action, diagAtivo.payload || {})}
              className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-[11px] uppercase tracking-wider cursor-pointer disabled:opacity-50 shrink-0"
            >
              ⚡ {diagAtivo.buttonLabel}
            </button>
          </div>
        )}

        {/* ABAS + BOTÃO DESTAQUE AUTO-FIX */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
          <div className="flex gap-2">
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
              Terminal &amp; Controle Remoto
            </button>
          </div>

          <button
            type="button"
            disabled={Boolean(enviandoCmd)}
            onClick={() => enviarComando('self_heal')}
            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50 transition-colors"
          >
            {enviandoCmd === 'self_heal' ? 'Executando...' : '⚡ Auto-Corrigir Tudo'}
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
                    Quando o totem reportar falhas de câmera, upload, serial ou heartbeat, elas aparecerão aqui com diagnóstico automático.
                  </p>
                </div>
              ) : (
                logs.map((item) => {
                  const nivelClass = NIVEL_STYLE[item.nivel] || NIVEL_STYLE.error;
                  const dataStr = item.criado_em
                    ? new Date(item.criado_em).toLocaleString('pt-BR')
                    : '';
                  const diagItem =
                    item.nivel !== 'info'
                      ? diagnosticarTextoErro(
                          `${item.mensagem} ${item.detalhes ? JSON.stringify(item.detalhes) : ''}`
                        )
                      : null;

                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl bg-zinc-950/90 border border-zinc-800/80 space-y-2"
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

                      {diagItem && (
                        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="text-[11px] text-amber-100 leading-snug">
                            <strong className="text-amber-300">Resumo:</strong> {diagItem.resumo}{' '}
                            <span className="text-zinc-300">{diagItem.acao}</span>
                          </p>
                          <button
                            type="button"
                            onClick={() => enviarComando(diagItem.action, diagItem.payload || {})}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-mono font-bold text-[10px] cursor-pointer shrink-0"
                          >
                            $ {diagItem.prompt}
                          </button>
                        </div>
                      )}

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
            {/* BOTÕES PRÉ-SETADOS POR CATEGORIA */}
            <div className="space-y-2 shrink-0 bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3">
              {GRUPOS_ACOES.map((grupo) => (
                <div key={grupo.titulo} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 w-24 shrink-0">
                    {grupo.titulo}
                  </span>
                  {grupo.acoes.map((acao, idx) => (
                    <button
                      key={`${acao.id}-${idx}`}
                      type="button"
                      disabled={Boolean(enviandoCmd)}
                      onClick={() => enviarComando(acao.id, acao.payload || {})}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${acao.cls}`}
                    >
                      {acao.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>

            {/* PROMPT CLI INTERATIVO SEGURO */}
            <form onSubmit={handleSubmitCli} className="flex items-center gap-2 shrink-0">
              <div className="flex-1 flex items-center gap-2 bg-black/80 border border-zinc-700 focus-within:border-amber-500 rounded-xl px-3 py-2">
                <span className="text-xs font-mono font-bold text-emerald-400 shrink-0">
                  fox@totem:~$
                </span>
                <input
                  type="text"
                  value={cliInput}
                  onChange={(e) => setCliInput(e.target.value)}
                  onKeyDown={handleCliKeyDown}
                  list="fox-cli-suggestions"
                  placeholder="Digite um comando (ex.: autofix, snapshot, scan-cameras, logs 100 power, ping 192.168.1.1, help)"
                  className="flex-1 bg-transparent text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
                <datalist id="fox-cli-suggestions">
                  {CLI_SUGESTOES.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <button
                type="submit"
                disabled={Boolean(enviandoCmd)}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50 shrink-0"
              >
                Enviar
              </button>
            </form>

            {cliAjuda && (
              <pre className="text-[11px] font-mono text-emerald-200 bg-black/80 border border-emerald-500/30 p-3 rounded-2xl whitespace-pre-wrap shrink-0 max-h-48 overflow-y-auto">
                {cliAjuda}
              </pre>
            )}

            {erroCmd && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 shrink-0">
                {erroCmd}
              </div>
            )}

            {/* HISTÓRICO DE SAÍDAS DO TERMINAL */}
            <div className="overflow-y-auto space-y-2.5 flex-1 pr-1">
              {carregandoCmds && comandos.length === 0 ? (
                <p className="text-center text-xs text-zinc-400 py-10 animate-pulse">
                  Carregando terminal remoto...
                </p>
              ) : comandos.length === 0 ? (
                <div className="text-center py-10 space-y-1.5">
                  <p className="text-xs font-bold text-zinc-300">Terminal Remoto Pronto</p>
                  <p className="text-[11px] text-zinc-500">
                    Clique em qualquer botão acima ou digite um comando (ex.: <code>help</code>). Em modo tempo real, o totem responde em ~2–4 segundos.
                  </p>
                </div>
              ) : (
                comandos.map((cmd) => {
                  const meta = cmd.result_meta && typeof cmd.result_meta === 'object' ? cmd.result_meta : null;
                  const diagFalha =
                    cmd.status === 'failed' && cmd.output
                      ? diagnosticarTextoErro(cmd.output)
                      : null;

                  return (
                    <div
                      key={cmd.id}
                      className="p-3 rounded-2xl bg-black/70 border border-zinc-800 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-amber-400">
                            $ {formatarTituloComando(cmd)}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              CMD_STATUS_BADGE[cmd.status] || CMD_STATUS_BADGE.pending
                            }`}
                          >
                            {cmd.status}
                          </span>
                          {cmd.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => cancelarComandoPendente(cmd.id)}
                              className="text-[10px] font-bold text-zinc-400 hover:text-red-300 underline cursor-pointer"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {cmd.created_at ? new Date(cmd.created_at).toLocaleTimeString('pt-BR') : ''}
                        </span>
                      </div>

                      {/* RENDERIZAÇÃO RICA: SNAPSHOT AO VIVO */}
                      {meta?.snapshot_b64 && (
                        <div className="rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950 p-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`data:${meta.mime || 'image/jpeg'};base64,${meta.snapshot_b64}`}
                            alt={`Snapshot ao vivo ${dispLogs.quadraNome || 'Quadra'}`}
                            className="w-full max-w-lg rounded-lg border border-zinc-800 mx-auto"
                          />
                        </div>
                      )}

                      {/* RENDERIZAÇÃO RICA: CHECKLIST AUTO-FIX */}
                      {Array.isArray(meta?.autofix_steps) && meta.autofix_steps.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {meta.autofix_steps.map((st, idx) => (
                            <div
                              key={`${cmd.id}-st-${idx}`}
                              className={`p-2 rounded-xl border text-[11px] ${
                                st.ok
                                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                                  : 'bg-red-500/10 border-red-500/30 text-red-200'
                              }`}
                            >
                              <p className="font-bold">
                                {st.ok ? '✅' : '❌'} {st.step}
                              </p>
                              <p className="text-[10px] opacity-90">{st.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* RENDERIZAÇÃO RICA: LINK REPLAY DE TESTE */}
                      {meta?.url_jogada && (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                          <span className="text-xs text-emerald-200 font-semibold">
                            Replay de teste publicado na nuvem!
                          </span>
                          <a
                            href={meta.url_jogada}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-[11px]"
                          >
                            Abrir Jogada ↗
                          </a>
                        </div>
                      )}

                      {/* RENDERIZAÇÃO RICA: CÂMERAS ENCONTRADAS NA REDE CABEADA */}
                      {Array.isArray(meta?.cameras_found) && meta.cameras_found.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {meta.cameras_found.map((cam) => (
                            <span
                              key={cam.ip}
                              className="text-[11px] font-mono bg-sky-500/15 text-sky-200 border border-sky-500/30 px-2.5 py-1 rounded-lg"
                            >
                              🎥 {cam.ip}:{cam.port} ({cam.latency_ms}ms)
                            </span>
                          ))}
                        </div>
                      )}

                      {cmd.output ? (
                        <pre className="text-[11px] font-mono text-zinc-200 whitespace-pre-wrap break-words bg-zinc-950 p-2.5 rounded-xl border border-zinc-800/70 max-h-64 overflow-y-auto">
                          {cmd.output}
                        </pre>
                      ) : (
                        <p className="text-[11px] font-mono text-zinc-500 italic">
                          {cmd.status === 'failed'
                            ? 'Sem saída registrada.'
                            : cmd.status === 'expired'
                            ? 'Comando expirou antes de o totem responder.'
                            : 'Aguardando resposta do totem (~2–4s em modo tempo real)...'}
                        </p>
                      )}

                      {diagFalha && (
                        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="text-[11px] text-amber-100 leading-snug">
                            <strong className="text-amber-300">O que pode ter ocorrido:</strong>{' '}
                            {diagFalha.resumo}{' '}
                            <span className="text-zinc-300">{diagFalha.acao}</span>
                          </p>
                          <button
                            type="button"
                            onClick={() => enviarComando(diagFalha.action, diagFalha.payload || {})}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-mono font-bold text-[10px] cursor-pointer shrink-0"
                          >
                            $ {diagFalha.prompt}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
