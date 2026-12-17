'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  CHANNEL_ACCENT_DOT,
  avaliarSaudeTotem,
  formatarHostCurto,
  formatarTempoRelativo,
} from './nocHelpers';
import {
  diagnosticarDispositivo,
  formatarUptimeCurto,
} from '@/lib/nocDiagnostics';

export default function NocQuadraCard({
  quadra,
  arenaId,
  omitHostInBadge,
  latestTotemRelease,
  rotacionandoDispId,
  desvinculandoDispId,
  onGerenciarToken,
  onAbrirLogs,
  onAbrirTerminal,
  onEditarRtsp,
  onDesvincular,
  onAbrirPareamento,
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

  const disp = quadra.dispositivos?.[0] || null;
  const saude = avaliarSaudeTotem(disp);
  const tel = disp?.telemetria && typeof disp.telemetria === 'object' ? disp.telemetria : null;
  const diagnostico = diagnosticarDispositivo(disp, saude);
  const uptimeCurto = tel?.uptime_sec !== undefined ? formatarUptimeCurto(tel.uptime_sec) : null;
  const reiniciouRecente = typeof tel?.uptime_sec === 'number' && tel.uptime_sec < 900;
  const tokenCurto = disp?.token_sufixo ? `...${disp.token_sufixo}` : 'Revogado';
  const temMetaMulti = Boolean(disp && (disp.host_id || disp.canal_indice));
  const partesMeta = [];
  if (disp?.canal_indice) partesMeta.push(`Canal ${disp.canal_indice}`);
  if (disp?.gpio_pin) partesMeta.push(`GPIO ${disp.gpio_pin}`);
  if (disp?.host_id && !omitHostInBadge) {
    partesMeta.push(formatarHostCurto(disp.host_id));
  }
  const dotCanal = CHANNEL_ACCENT_DOT[disp?.canal_indice] || 'bg-sky-400';

  const versaoAtualizada = Boolean(
    disp &&
      latestTotemRelease?.sha256 &&
      disp.daemon_sha256 === latestTotemRelease.sha256 &&
      (!latestTotemRelease.version || disp.daemon_version === latestTotemRelease.version)
  );

  const cardBorder =
    saude.status === 'online'
      ? 'bg-zinc-950/85 border-emerald-500/25'
      : saude.status === 'camera_off'
      ? 'bg-zinc-950/85 border-red-500/40'
      : saude.status === 'offline'
      ? 'bg-zinc-950/75 border-amber-500/30'
      : 'bg-zinc-950/45 border-zinc-800';

  return (
    <div className={`p-3.5 rounded-2xl border space-y-2.5 flex flex-col justify-between ${cardBorder}`}>
      <div className="space-y-2.5">
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0 space-y-1">
            <h4 className="text-xs font-black text-white uppercase truncate">
              {quadra.nome}
            </h4>
            {temMetaMulti && partesMeta.length > 0 && (
              <span
                title={disp.host_id ? `Host: ${disp.host_id}` : undefined}
                className="inline-flex items-center gap-1.5 text-[10px] font-mono text-zinc-300 bg-zinc-900/90 border border-zinc-800 px-2 py-0.5 rounded-md max-w-full truncate"
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCanal}`} />
                <span className="truncate">{partesMeta.join(' · ')}</span>
              </span>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1.5 text-[9px] font-bold uppercase px-2 py-0.5 rounded-full border shrink-0 ${
              saude.status === 'online'
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                : saude.status === 'camera_off'
                ? 'bg-red-500/10 text-red-400 border-red-500/30'
                : saude.status === 'offline'
                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                : 'bg-zinc-900 text-zinc-400 border-zinc-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                saude.status === 'online'
                  ? 'bg-emerald-400 animate-pulse'
                  : saude.status === 'camera_off'
                  ? 'bg-red-400 animate-ping'
                  : saude.status === 'offline'
                  ? 'bg-amber-400'
                  : 'bg-zinc-500'
              }`}
            />
            <span>{saude.label}</span>
          </span>
        </div>

        {disp && (
          <div className="space-y-2">
            <div className="text-[10px] font-mono text-zinc-400 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">
                  Ping:{' '}
                  <span className="text-zinc-200">{formatarTempoRelativo(disp.ultimo_heartbeat)}</span>
                </span>
                {versaoAtualizada ? (
                  <span className="text-emerald-400 font-bold">v{disp.daemon_version} ✓</span>
                ) : (
                  <span className="text-amber-400 font-bold">
                    {disp.daemon_version ? `v${disp.daemon_version} ⚠` : 'pré-OTA'}
                  </span>
                )}
              </div>

              <p className="truncate text-zinc-500">
                RTSP: <span className="text-zinc-300">{disp.camera_url || 'Padrão local'}</span>
              </p>

              {disp.fila_offline_qtd > 0 && (
                <p className="text-amber-400 font-bold">
                  ● {disp.fila_offline_qtd} vídeo(s) na fila offline
                </p>
              )}

              {tel && (
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  {typeof tel.cpu_temp_c === 'number' && (
                    <span
                      title="Temperatura da CPU do Raspberry Pi"
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${
                        tel.cpu_temp_c >= 78
                          ? 'bg-red-500/15 text-red-300 border-red-500/35'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800'
                      }`}
                    >
                      {tel.cpu_temp_c}°C
                    </span>
                  )}
                  {(tel.undervoltage_now || tel.undervoltage_past) && (
                    <span
                      title={`Subtensão elétrica detectada (${tel.throttled_hex || 'throttled'})`}
                      className="px-1.5 py-0.5 rounded-md border text-[9px] font-bold bg-red-500/15 text-red-300 border-red-500/35"
                    >
                      ⚡ Subtensão
                    </span>
                  )}
                  {typeof tel.eth_speed_mbps === 'number' && tel.eth_speed_mbps > 0 && (
                    <span
                      title={`Interface ${tel.net_iface || 'eth0'} · IP ${tel.ip_local || 'n/a'}`}
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${
                        tel.eth_speed_mbps <= 10 || tel.eth_carrier === false
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800'
                      }`}
                    >
                      🔌 {tel.eth_speed_mbps}M
                    </span>
                  )}
                  {typeof tel.disk_used_pct === 'number' && (
                    <span
                      title="Uso do armazenamento local (microSD)"
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${
                        tel.disk_used_pct >= 85
                          ? 'bg-red-500/15 text-red-300 border-red-500/35'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                      }`}
                    >
                      SD {Math.round(tel.disk_used_pct)}%
                    </span>
                  )}
                  {uptimeCurto && (
                    <span
                      title={
                        reiniciouRecente
                          ? 'Raspberry Pi reiniciou recentemente (possível queda de energia)'
                          : 'Tempo ligado (uptime)'
                      }
                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${
                        reiniciouRecente
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                      }`}
                    >
                      Up {uptimeCurto}
                    </span>
                  )}
                  {tel.clock_synced === false && (
                    <span
                      title="Relógio NTP dessincronizado"
                      className="px-1.5 py-0.5 rounded-md border text-[9px] font-bold bg-red-500/15 text-red-300 border-red-500/35"
                    >
                      ⏱ Relógio Off
                    </span>
                  )}
                </div>
              )}
            </div>

            {disp.ultimo_erro && (
              <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/25 text-[10px] text-red-300 leading-snug break-words">
                <span className="font-black uppercase text-red-400">Erro: </span>
                <span>{disp.ultimo_erro}</span>
              </div>
            )}

            {diagnostico && (
              <div
                className={`p-2.5 rounded-xl border text-[10px] leading-snug space-y-1.5 ${
                  diagnostico.severidade === 'critico'
                    ? 'bg-red-500/10 border-red-500/30 text-red-100'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                }`}
              >
                <p>
                  <span className="font-black uppercase text-amber-300">Diagnóstico: </span>
                  {diagnostico.resumo}
                </p>
                <p className="text-zinc-300">
                  <span className="font-bold text-white">Como resolver: </span>
                  {diagnostico.acao}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <code className="text-[9px] font-mono bg-black/50 text-emerald-300 px-1.5 py-0.5 rounded border border-zinc-800">
                    $ {diagnostico.prompt}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      onAbrirTerminal(disp, quadra.nome, {
                        action: diagnostico.action,
                        payload: diagnostico.payload || {},
                      })
                    }
                    className="text-[10px] font-black bg-amber-500 hover:bg-amber-400 text-zinc-950 px-2 py-1 rounded-lg cursor-pointer transition-colors"
                  >
                    ⚡ {diagnostico.buttonLabel}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {disp ? (
        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-zinc-800/70">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onAbrirLogs(disp, quadra.nome)}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
            >
              Logs
            </button>
            <button
              type="button"
              onClick={() => onAbrirTerminal(disp, quadra.nome)}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-emerald-300 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
            >
              Terminal
            </button>
            <button
              type="button"
              onClick={() => onEditarRtsp(disp)}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-amber-400 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
            >
              RTSP
            </button>
          </div>

          {/* MENU CONTEXTUAL PARA AÇÕES SENSÍVEIS / DESTRUTIVAS */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuAberto((prev) => !prev)}
              aria-label={`Mais ações da quadra ${quadra.nome}`}
              aria-expanded={menuAberto}
              className="w-7 h-7 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-xs font-black cursor-pointer transition-colors"
            >
              ⋯
            </button>

            {menuAberto && (
              <div className="absolute right-0 bottom-9 z-30 w-52 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl p-1.5 space-y-1 animate-fadeIn">
                <div className="px-2.5 py-1.5 text-[10px] font-mono text-zinc-400 border-b border-zinc-800 flex items-center justify-between">
                  <span>Token</span>
                  <span className={disp.token_sufixo ? 'text-zinc-200' : 'text-red-400 font-bold'}>
                    {tokenCurto}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={rotacionandoDispId === disp.id}
                  onClick={() => {
                    setMenuAberto(false);
                    onGerenciarToken(disp, 'rotacionar', quadra.nome);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-emerald-400 hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                >
                  {rotacionandoDispId === disp.id ? 'Atualizando...' : 'Rotacionar Token'}
                </button>

                {disp.token_sufixo && (
                  <button
                    type="button"
                    disabled={rotacionandoDispId === disp.id}
                    onClick={() => {
                      setMenuAberto(false);
                      onGerenciarToken(disp, 'revogar', quadra.nome);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-orange-400 hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                  >
                    Revogar Token
                  </button>
                )}

                <div className="border-t border-zinc-800 pt-1">
                  <button
                    type="button"
                    disabled={desvinculandoDispId === disp.id}
                    onClick={() => {
                      setMenuAberto(false);
                      onDesvincular(disp, quadra.nome);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-red-400 hover:bg-red-500/15 cursor-pointer disabled:opacity-50"
                  >
                    {desvinculandoDispId === disp.id ? 'Desvinculando...' : 'Desvincular Totem'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onAbrirPareamento(arenaId, quadra.id)}
          className="w-full py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>+ Vincular Totem</span>
        </button>
      )}
    </div>
  );
}
