'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { isSuperAdmin } from '../../lib/auth';
import { fetchComToken } from '../../lib/apiClient';
import AppHeader from '@/components/AppHeader';
import CustomSelect from '@/components/CustomSelect';
import { IconBuilding, IconX } from '@/components/icons';
import NocLgpdSection from './components/NocLgpdSection';
import NocEditModals from './components/NocEditModals';
import NocLogsModal from './components/NocLogsModal';
import NocFleetModal from './components/NocFleetModal';

const IconRadio = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <circle cx="12" cy="12" r="2" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M16.24 7.76a6 6 0 010 8.49m-8.48-.01a6 6 0 010-8.49m11.31-2.82a10 10 0 010 14.14m-14.14 0a10 10 0 010-14.14" />
  </svg>
);

const IconShield = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

const IconMail = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const IconPhone = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
  </svg>
);

const IconChevronDown = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
  </svg>
);

function limparTelefoneWhatsapp(tel) {
  const digitos = String(tel || '').replace(/\D/g, '');
  if (!digitos) return '';
  return digitos.startsWith('55') ? digitos : `55${digitos}`;
}

function formatarTempoRelativo(isoDate) {
  if (!isoDate) return 'Sem heartbeat';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  return new Date(isoDate).toLocaleDateString('pt-BR');
}

function avaliarSaudeTotem(disp) {
  if (!disp) return { status: 'sem_totem', label: 'Sem Totem' };
  const lastMs = disp.ultimo_heartbeat ? new Date(disp.ultimo_heartbeat).getTime() : 0;
  const online = lastMs > 0 && Date.now() - lastMs < 3 * 60 * 1000;
  if (!online) return { status: 'offline', label: lastMs ? 'Offline' : 'Aguardando Ping' };
  if (disp.camera_online === false) return { status: 'camera_off', label: 'Câmera Off' };
  return { status: 'online', label: 'Online' };
}

const CHANNEL_ACCENT_DOT = {
  1: 'bg-amber-400',
  2: 'bg-emerald-400',
  3: 'bg-blue-400',
  4: 'bg-purple-400',
  5: 'bg-red-400',
  6: 'bg-cyan-400',
  7: 'bg-lime-400',
  8: 'bg-pink-400',
};

function formatarHostCurto(hostId) {
  if (!hostId || typeof hostId !== 'string') return '';
  return hostId.length > 12 ? hostId.slice(0, 12) : hostId;
}

function agruparQuadrasPorHost(quadras) {
  const lista = Array.isArray(quadras) ? quadras : [];
  const porHost = new Map();

  lista.forEach((quadra) => {
    const hostId = quadra.dispositivos?.[0]?.host_id || null;
    if (!hostId) return;
    if (!porHost.has(hostId)) porHost.set(hostId, []);
    porHost.get(hostId).push(quadra);
  });

  const gruposMulti = [];
  const hostsMultiSet = new Set();

  porHost.forEach((items, hostId) => {
    if (items.length >= 2) {
      hostsMultiSet.add(hostId);
      const ordenadas = [...items].sort((a, b) => {
        const ca = a.dispositivos?.[0]?.canal_indice ?? 99;
        const cb = b.dispositivos?.[0]?.canal_indice ?? 99;
        return ca - cb;
      });
      let online = 0;
      let alertas = 0;
      ordenadas.forEach((q) => {
        const st = avaliarSaudeTotem(q.dispositivos?.[0]).status;
        if (st === 'online') online += 1;
        else if (st === 'offline' || st === 'camera_off') alertas += 1;
      });
      gruposMulti.push({ hostId, quadras: ordenadas, online, alertas });
    }
  });

  if (gruposMulti.length === 0) {
    return { modoAgrupado: false, gruposMulti: [], individuais: lista };
  }

  gruposMulti.sort((a, b) => a.hostId.localeCompare(b.hostId));
  const individuais = lista.filter((q) => {
    const hostId = q.dispositivos?.[0]?.host_id || null;
    return !hostId || !hostsMultiSet.has(hostId);
  });

  return { modoAgrupado: true, gruposMulti, individuais };
}

function NocQuadraCard({
  quadra,
  arenaId,
  omitHostInBadge,
  latestTotemRelease,
  rotacionandoDispId,
  desvinculandoDispId,
  onGerenciarToken,
  onAbrirLogs,
  onEditarRtsp,
  onDesvincular,
  onAbrirPareamento,
}) {
  const disp = quadra.dispositivos?.[0] || null;
  const saude = avaliarSaudeTotem(disp);
  const tokenCurto = disp?.token_sufixo ? `...${disp.token_sufixo}` : 'Revogado';
  const temMetaMulti = Boolean(disp && (disp.host_id || disp.canal_indice));
  const partesMeta = [];
  if (disp?.canal_indice) partesMeta.push(`Canal ${disp.canal_indice}`);
  if (disp?.gpio_pin) partesMeta.push(`GPIO ${disp.gpio_pin}`);
  if (disp?.host_id && !omitHostInBadge) {
    partesMeta.push(formatarHostCurto(disp.host_id));
  }
  const dotCanal = CHANNEL_ACCENT_DOT[disp?.canal_indice] || 'bg-sky-400';

  return (
    <div
      className={`p-3.5 rounded-2xl border space-y-2.5 ${
        saude.status === 'online'
          ? 'bg-zinc-950/80 border-emerald-500/25'
          : saude.status === 'camera_off'
          ? 'bg-zinc-950/80 border-red-500/35'
          : 'bg-zinc-950/40 border-zinc-800'
      }`}
    >
      <div className="flex justify-between items-start gap-2">
        <div className="min-w-0 space-y-1">
          <span className="text-[9px] font-mono uppercase text-zinc-500 block">
            Quadra
          </span>
          <h4 className="text-xs font-black text-white uppercase truncate">
            {quadra.nome}
          </h4>
          {temMetaMulti && partesMeta.length > 0 && (
            <span
              title={disp.host_id ? `Host: ${disp.host_id}` : undefined}
              className="inline-flex items-center gap-1.5 text-[10px] font-mono text-zinc-300 bg-zinc-900/90 border border-zinc-700/80 px-2 py-0.5 rounded-md max-w-full truncate"
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCanal}`} />
              <span className="truncate">{partesMeta.join(' • ')}</span>
            </span>
          )}
        </div>

        <span
          className={`inline-flex items-center gap-1.5 text-[9px] font-bold uppercase px-2 py-0.5 rounded-full border shrink-0 ${
            saude.status === 'online'
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              : saude.status === 'camera_off'
              ? 'bg-red-500/10 text-red-400 border-red-500/30'
              : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              saude.status === 'online'
                ? 'bg-emerald-400 animate-pulse'
                : saude.status === 'camera_off'
                ? 'bg-red-400 animate-ping'
                : 'bg-amber-400'
            }`}
          />
          <span>{saude.label}</span>
        </span>
      </div>

      {disp ? (
        <div className="space-y-2">
          <div className="text-[10px] font-mono text-zinc-400 space-y-1">
            <p className="truncate">
              RTSP: <span className="text-zinc-200">{disp.camera_url || 'Padrão local'}</span>
            </p>
            <p className="text-zinc-500">
              Ping: <span className="text-zinc-300">{formatarTempoRelativo(disp.ultimo_heartbeat)}</span>
              {disp.fila_offline_qtd > 0 && (
                <span className="text-amber-400 font-bold">
                  {' '}
                  &bull; {disp.fila_offline_qtd} na fila offline
                </span>
              )}
            </p>
            <p className="text-zinc-500">
              Versão:{' '}
              {latestTotemRelease?.sha256 &&
              disp.daemon_sha256 === latestTotemRelease.sha256 &&
              disp.daemon_version === latestTotemRelease.version ? (
                <span className="text-emerald-400 font-bold">
                  v{disp.daemon_version} ✓
                </span>
              ) : (
                <span className="text-amber-400 font-bold">
                  {disp.daemon_version ? `v${disp.daemon_version} (Desatualizado)` : 'pré-OTA'}
                </span>
              )}
            </p>
          </div>

          {disp.ultimo_erro && (
            <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/25 text-[10px] text-red-300 leading-snug break-words">
              <span className="font-black uppercase text-red-400">Último erro: </span>
              <span>{disp.ultimo_erro}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <span
              className={`text-[10px] font-mono font-bold border px-2.5 py-1 rounded-lg ${
                disp.token_sufixo
                  ? 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  : 'bg-red-500/10 border-red-500/30 text-red-400'
              }`}
            >
              Token ({tokenCurto})
            </span>
            <button
              type="button"
              disabled={rotacionandoDispId === disp.id}
              onClick={() => onGerenciarToken(disp, 'rotacionar')}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-400 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {rotacionandoDispId === disp.id ? 'Atualizando...' : 'Rotacionar Token'}
            </button>
            {disp.token_sufixo && (
              <button
                type="button"
                disabled={rotacionandoDispId === disp.id}
                onClick={() => onGerenciarToken(disp, 'revogar')}
                className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-orange-400 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-50"
              >
                Revogar
              </button>
            )}
            <button
              type="button"
              onClick={() => onAbrirLogs(disp, quadra.nome)}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 px-2.5 py-1 rounded-lg cursor-pointer"
            >
              Logs
            </button>
            <button
              type="button"
              onClick={() => onEditarRtsp(disp)}
              className="text-[10px] font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-400 px-2.5 py-1 rounded-lg cursor-pointer"
            >
              Editar RTSP
            </button>
            <button
              type="button"
              disabled={desvinculandoDispId === disp.id}
              onClick={() => onDesvincular(disp)}
              className="text-[10px] font-bold bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {desvinculandoDispId === disp.id ? 'Desvinculando...' : 'Desvincular'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onAbrirPareamento(arenaId, quadra.id)}
          className="w-full py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <IconRadio className="w-3 h-3" />
          <span>Vincular Totem</span>
        </button>
      )}
    </div>
  );
}

export default function SuperAdminNOCPage() {
  const router = useRouter();

  const [autorizado, setAutorizado] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [arenas, setArenas] = useState([]);
  const [totalReplays, setTotalReplays] = useState(0);
  const [latestTotemRelease, setLatestTotemRelease] = useState(null);
  const [modalFrota, setModalFrota] = useState(false);
  const [buscaArena, setBuscaArena] = useState('');
  const [filtroSaude, setFiltroSaude] = useState('todas'); // 'todas' | 'alertas' | 'online' | 'pausadas'
  const [arenasExpandidas, setArenasExpandidas] = useState({});
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState('');
  const [toast, setToast] = useState(null);

  // Modal Nova Arena + Gestor
  const [modalNovaArena, setModalNovaArena] = useState(false);
  const [novaArenaForm, setNovaArenaForm] = useState({
    nome: '',
    cidade: '',
    estado: 'SP',
    limite_quadras: 2,
    plano_nome: 'Plano 2 Quadras',
    nome_gestor: '',
    email_gestor: '',
    telefone_gestor: '',
  });
  const [criandoArena, setCriandoArena] = useState(false);
  const [acessoGerado, setAcessoGerado] = useState(null);

  // Modal Editar Arena / Plano / Pausa
  const [arenaEditando, setArenaEditando] = useState(null);
  const [editArenaForm, setEditArenaForm] = useState({
    nome: '',
    cidade: '',
    estado: '',
    plano_nome: '',
    limite_quadras: 2,
    telefone_gestor: '',
    ativa: true,
  });
  const [salvandoArena, setSalvandoArena] = useState(false);

  // Modal Pareamento Master
  const [modalPareamento, setModalPareamento] = useState(false);
  const [arenaSelModal, setArenaSelModal] = useState('');
  const [quadraSelModal, setQuadraSelModal] = useState('');
  const [codigoTotem, setCodigoTotem] = useState('');
  const [cameraUrlParear, setCameraUrlParear] = useState('');
  const [ativandoTotem, setAtivandoTotem] = useState(false);

  // Modal Editar RTSP do Dispositivo
  const [dispEditando, setDispEditando] = useState(null);
  const [editCameraUrl, setEditCameraUrl] = useState('');
  const [salvandoDisp, setSalvandoDisp] = useState(false);

  // Modal Logs / Telemetria de Erros do Totem
  const [dispLogs, setDispLogs] = useState(null);
  const [logsTotem, setLogsTotem] = useState([]);
  const [carregandoLogs, setCarregandoLogs] = useState(false);
  const [avisoLogs, setAvisoLogs] = useState('');
  const [limpandoLogs, setLimpandoLogs] = useState(false);
  const [pausandoArenaId, setPausandoArenaId] = useState(null);
  const [desvinculandoDispId, setDesvinculandoDispId] = useState(null);
  const [rotacionandoDispId, setRotacionandoDispId] = useState(null);
  const [tokenRotacionadoModal, setTokenRotacionadoModal] = useState(null);

  // Central LGPD (Busca e Exclusão por ID)
  const [lgpdReplayId, setLgpdReplayId] = useState('');
  const [lgpdBuscando, setLgpdBuscando] = useState(false);
  const [lgpdResultado, setLgpdResultado] = useState(null);
  const [lgpdExcluindo, setLgpdExcluindo] = useState(false);

  const toastTimeoutRef = useRef(null);

  const exibirToast = (msg) => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    setToast(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToast(null);
      toastTimeoutRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  const recarregarDados = useCallback(async () => {
    setAtualizando(true);
    try {
      const json = await fetchComToken('/api/admin/arenas');
      if (!json) {
        throw new Error('Erro ao carregar arenas.');
      }

      const listaArenas = json.arenas || [];
      setArenas(listaArenas);
      setTotalReplays(json.totalReplays || 0);
      setLatestTotemRelease(json.latestTotemRelease || null);
      setUltimaAtualizacao(new Date().toLocaleTimeString('pt-BR'));

      // Se houver até 4 arenas e o mapa ainda estiver vazio, expande por padrão para conveniência
      setArenasExpandidas((prev) => {
        if (Object.keys(prev).length > 0 || listaArenas.length > 4) return prev;
        const inicial = {};
        listaArenas.forEach((a) => {
          inicial[a.id] = true;
        });
        return inicial;
      });
    } catch (e) {
      console.error('Erro ao carregar NOC:', e);
    } finally {
      setAtualizando(false);
    }
  }, []);

  // Auto-refresh opcional (30s) para monitoramento em tela/TV (pausa quando aba está oculta)
  useEffect(() => {
    if (!autoRefresh || !autorizado) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      recarregarDados();
    }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, autorizado, recarregarDados]);

  // Fechar modais com Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      setModalPareamento(false);
      setModalNovaArena(false);
      setArenaEditando(null);
      setDispEditando(null);
      setDispLogs(null);
      setModalFrota(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Super Admin Guard
  useEffect(() => {
    async function verificarSuperAdmin() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          router.replace('/entrar?redirect=/admin&motivo=gestor');
          return;
        }
        if (!isSuperAdmin(user)) {
          router.replace('/');
          return;
        }
        setAutorizado(true);
        await recarregarDados();
      } catch (err) {
        console.error(err);
        router.replace('/');
      } finally {
        setCarregando(false);
      }
    }
    verificarSuperAdmin();
  }, [router, recarregarDados]);

  // 1. Criar Nova Arena Parceira + Conta do Gestor
  const handleCriarNovaArena = async (e) => {
    e.preventDefault();
    setCriandoArena(true);
    try {
      const json = await fetchComToken('/api/admin/arenas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(novaArenaForm),
      });

      setAcessoGerado(json);
      setNovaArenaForm({
        nome: '',
        cidade: '',
        estado: 'SP',
        limite_quadras: 2,
        plano_nome: 'Plano 2 Quadras',
        nome_gestor: '',
        email_gestor: '',
        telefone_gestor: '',
      });
      await recarregarDados();
      exibirToast('Nova Arena Parceira provisionada com sucesso!');
    } catch (err) {
      exibirToast(err.message || 'Falha ao cadastrar arena.');
    } finally {
      setCriandoArena(false);
    }
  };

  const montarMensagemCredenciais = (info) => {
    const origem = typeof window !== 'undefined' ? window.location.origin : 'https://www.foxreplay.com.br';
    if (info.gestor.contaExistente) {
      return (
        `🏟️ *Bem-vindo à Fox Replay — ${info.arena.nome}!*\n\n` +
        `Sua arena já foi ativada no seu cadastro existente (${info.gestor.email}).\n` +
        `Acesse seu Painel do Gestor usando sua senha atual em:\n${origem}/entrar`
      );
    }
    return (
      `🏟️ *Bem-vindo à Fox Replay — ${info.arena.nome}!*\n\n` +
      `Sua conta de Gestor (${info.gestor.email}) foi criada!\n` +
      `Use o link exclusivo abaixo para definir sua senha e ativar seu acesso:\n` +
      `🔗 ${info.gestor.linkAtivacao || `${origem}/entrar`}`
    );
  };

  // 2. Editar Arena / Plano / Pausa Suave
  const abrirEditarArena = (arena) => {
    setArenaEditando(arena);
    setEditArenaForm({
      nome: arena.nome || '',
      cidade: arena.cidade || '',
      estado: arena.estado || 'SP',
      plano_nome: arena.plano_nome || 'Plano Padrão',
      limite_quadras: arena.limite_quadras || 2,
      telefone_gestor: arena.gestor_telefone || '',
      ativa: arena.ativa !== false,
    });
  };

  const handleSalvarEdicaoArena = async (e) => {
    e.preventDefault();
    if (!arenaEditando) return;
    setSalvandoArena(true);
    try {
      await fetchComToken('/api/admin/arenas', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: arenaEditando.id, ...editArenaForm }),
      });

      setArenaEditando(null);
      await recarregarDados();
      exibirToast('Arena e plano atualizados com sucesso!');
    } catch (err) {
      exibirToast(err.message || 'Erro ao salvar arena.');
    } finally {
      setSalvandoArena(false);
    }
  };

  const handleAlternarPausaArena = async (arena) => {
    const novoStatus = arena.ativa === false;
    setPausandoArenaId(arena.id);
    try {
      await fetchComToken('/api/admin/arenas', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: arena.id, ativa: novoStatus }),
      });

      await recarregarDados();
      exibirToast(novoStatus ? `Arena "${arena.nome}" reativada!` : `Arena "${arena.nome}" pausada (pausa suave).`);
    } catch (err) {
      exibirToast(err.message || 'Falha ao alterar status da arena.');
    } finally {
      setPausandoArenaId(null);
    }
  };

  // 3. Pareamento Master de Totem
  const handleAtivarTotemMaster = async (e) => {
    e.preventDefault();
    if (!quadraSelModal || !codigoTotem.trim()) {
      exibirToast('Selecione a quadra e informe o código da TV.');
      return;
    }
    setAtivandoTotem(true);
    try {
      let cod = codigoTotem.trim().toUpperCase();
      if (cod.length === 6 && !cod.includes('-')) {
        cod = `${cod.substring(0, 3)}-${cod.substring(3, 6)}`;
      }
      const { error } = await supabase.rpc('vincular_totem_por_codigo', {
        p_codigo: cod,
        p_quadra_id: quadraSelModal,
        p_camera_url: cameraUrlParear.trim() || null,
      });
      if (error) throw new Error(error.message || 'Código inválido ou expirado.');

      exibirToast('Totem vinculado com sucesso!');
      setModalPareamento(false);
      setCodigoTotem('');
      setCameraUrlParear('');
      await recarregarDados();
    } catch (err) {
      exibirToast(err.message || 'Erro ao vincular totem.');
    } finally {
      setAtivandoTotem(false);
    }
  };

  // 4. Editar RTSP, Rotacionar/Revogar Token ou Desvincular Dispositivo
  const handleSalvarCameraDisp = async (e) => {
    e.preventDefault();
    if (!dispEditando) return;
    setSalvandoDisp(true);
    try {
      await fetchComToken('/api/admin/dispositivos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: dispEditando.id, camera_url: editCameraUrl.trim() }),
      });

      setDispEditando(null);
      await recarregarDados();
      exibirToast('URL RTSP atualizada! O totem sincronizará no próximo heartbeat (até 60s).');
    } catch (err) {
      exibirToast(err.message || 'Erro ao atualizar câmera.');
    } finally {
      setSalvandoDisp(false);
    }
  };

  const handleGerenciarTokenDisp = async (disp, acao) => {
    const msgConfirm =
      acao === 'revogar'
        ? 'Revogar o token deste totem? Ele perderá acesso à API imediatamente até ser rotacionado ou repareado.'
        : 'Rotacionar o token deste totem? O token anterior deixará de funcionar imediatamente e será necessário atualizar o config.json do Raspberry Pi.';

    if (!window.confirm(msgConfirm)) return;

    setRotacionandoDispId(disp.id);
    try {
      const json = await fetchComToken('/api/admin/dispositivos/rotate-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: disp.id, acao }),
      });

      if (acao === 'rotacionar' && json?.novo_token) {
        setTokenRotacionadoModal({
          dispositivoId: disp.id,
          novoToken: json.novo_token,
          tokenSufixo: json.token_sufixo,
        });
      } else {
        exibirToast('Token revogado com sucesso.');
      }

      await recarregarDados();
    } catch (err) {
      exibirToast(err.message || 'Falha ao atualizar token do dispositivo.');
    } finally {
      setRotacionandoDispId(null);
    }
  };

  const handleDesvincularDispositivo = async (disp) => {
    if (!window.confirm('Desvincular este totem da quadra? Ele deixará de enviar vídeos até ser pareado novamente.')) {
      return;
    }
    setDesvinculandoDispId(disp.id);
    try {
      await fetchComToken(`/api/admin/dispositivos?id=${encodeURIComponent(disp.id)}`, {
        method: 'DELETE',
      });

      await recarregarDados();
      exibirToast('Totem desvinculado! A quadra está livre para novo pareamento.');
    } catch (err) {
      exibirToast(err.message || 'Erro ao desvincular totem.');
    } finally {
      setDesvinculandoDispId(null);
    }
  };

  // 5. Central LGPD (Buscar e Excluir Replay por ID)
  const handleBuscarReplayLgpd = async (e) => {
    e.preventDefault();
    const idLimpo = lgpdReplayId.trim();
    if (!idLimpo) return;
    setLgpdBuscando(true);
    setLgpdResultado(null);
    try {
      const json = await fetchComToken(`/api/replays/${encodeURIComponent(idLimpo)}`);
      setLgpdResultado(json.replay);
    } catch (err) {
      exibirToast(err.message || 'Replay não encontrado.');
    } finally {
      setLgpdBuscando(false);
    }
  };

  const handleExcluirReplayLgpd = async () => {
    if (!lgpdResultado) return;
    if (!window.confirm('Excluir este vídeo permanentemente do banco e do Storage (LGPD)?')) return;
    setLgpdExcluindo(true);
    try {
      await fetchComToken(`/api/replays/${encodeURIComponent(lgpdResultado.id)}`, {
        method: 'DELETE',
      });

      setLgpdResultado(null);
      setLgpdReplayId('');
      await recarregarDados();
      exibirToast('Replay removido permanentemente do banco e do Storage!');
    } catch (err) {
      exibirToast(err.message || 'Erro na exclusão LGPD.');
    } finally {
      setLgpdExcluindo(false);
    }
  };

  const abrirLogsDispositivo = async (disp, quadraNome) => {
    setDispLogs({ ...disp, quadraNome });
    setCarregandoLogs(true);
    setAvisoLogs('');
    try {
      const json = await fetchComToken(
        `/api/admin/dispositivos/logs?dispositivoId=${encodeURIComponent(disp.id)}`
      );
      setLogsTotem(json.logs || []);
      if (json.aviso) setAvisoLogs(json.aviso);
    } catch (err) {
      setLogsTotem([]);
      setAvisoLogs(err.message || 'Não foi possível carregar os logs.');
    } finally {
      setCarregandoLogs(false);
    }
  };

  const limparLogsDispositivo = async () => {
    if (!dispLogs?.id) return;
    setLimpandoLogs(true);
    try {
      await fetchComToken(
        `/api/admin/dispositivos/logs?dispositivoId=${encodeURIComponent(dispLogs.id)}`,
        { method: 'DELETE' }
      );
      setLogsTotem([]);
      exibirToast('Logs do totem limpos!');
      await recarregarDados();
    } catch (err) {
      exibirToast(err.message || 'Erro ao limpar logs.');
    } finally {
      setLimpandoLogs(false);
    }
  };

  const analisarSaudeArena = useCallback((arena) => {
    const quadras = arena.quadras || [];
    let online = 0;
    let offline = 0;
    let cameraOff = 0;
    let semTotem = 0;
    let filaOffline = 0;
    const contagemPorHost = new Map();

    quadras.forEach((q) => {
      const disp = q.dispositivos?.[0];
      if (!disp) {
        semTotem += 1;
        return;
      }
      if (disp.host_id) {
        contagemPorHost.set(disp.host_id, (contagemPorHost.get(disp.host_id) || 0) + 1);
      }
      if (disp.fila_offline_qtd > 0) filaOffline += disp.fila_offline_qtd;
      const saude = avaliarSaudeTotem(disp);
      if (saude.status === 'online') online += 1;
      else if (saude.status === 'camera_off') cameraOff += 1;
      else offline += 1;
    });

    let hostsMultiCanal = 0;
    contagemPorHost.forEach((qtd) => {
      if (qtd >= 2) hostsMultiCanal += 1;
    });

    const temAlerta = arena.ativa !== false && (offline > 0 || cameraOff > 0 || filaOffline > 0);
    return {
      totalQuadras: quadras.length,
      online,
      offline,
      cameraOff,
      semTotem,
      filaOffline,
      temAlerta,
      hostsUnicos: contagemPorHost.size,
      hostsMultiCanal,
    };
  }, []);

  // Métricas NOC + Filtros Inteligentes
  const contagensFiltro = useMemo(() => {
    let alertas = 0;
    let online = 0;
    let pausadas = 0;
    arenas.forEach((a) => {
      if (a.ativa === false) {
        pausadas += 1;
        return;
      }
      const s = analisarSaudeArena(a);
      if (s.temAlerta) alertas += 1;
      else if (s.totalQuadras > 0 && s.online === s.totalQuadras) online += 1;
    });
    return { todas: arenas.length, alertas, online, pausadas };
  }, [arenas, analisarSaudeArena]);

  const arenasFiltradas = useMemo(() => {
    const t = buscaArena.trim().toLowerCase();
    return arenas.filter((a) => {
      if (filtroSaude === 'pausadas' && a.ativa !== false) return false;
      if (filtroSaude === 'alertas') {
        if (a.ativa === false || !analisarSaudeArena(a).temAlerta) return false;
      }
      if (filtroSaude === 'online') {
        const s = analisarSaudeArena(a);
        if (a.ativa === false || s.totalQuadras === 0 || s.online !== s.totalQuadras) return false;
      }

      if (!t) return true;
      const bateHost = (a.quadras || []).some((q) =>
        (q.dispositivos?.[0]?.host_id || '').toLowerCase().includes(t)
      );
      return (
        bateHost ||
        (a.nome || '').toLowerCase().includes(t) ||
        (a.cidade || '').toLowerCase().includes(t) ||
        (a.gestor_email || '').toLowerCase().includes(t) ||
        (a.gestor_telefone || '').toLowerCase().includes(t) ||
        (a.gestor_nome || '').toLowerCase().includes(t)
      );
    });
  }, [arenas, buscaArena, filtroSaude, analisarSaudeArena]);

  const todasExpandidas =
    arenasFiltradas.length > 0 && arenasFiltradas.every((a) => Boolean(arenasExpandidas[a.id]));

  const alternarExpandirArena = (id) => {
    setArenasExpandidas((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const alternarTodasArenas = () => {
    if (todasExpandidas) {
      setArenasExpandidas({});
    } else {
      const novo = {};
      arenasFiltradas.forEach((a) => {
        novo[a.id] = true;
      });
      setArenasExpandidas(novo);
    }
  };

  const resumoGlobal = useMemo(() => {
    let quadrasTotal = 0;
    let totensTotal = 0;
    let totensOnline = 0;
    let totensDesatualizados = 0;
    let arenasAtivas = 0;
    arenas.forEach((a) => {
      if (a.ativa !== false) arenasAtivas += 1;
      (a.quadras || []).forEach((q) => {
        quadrasTotal += 1;
        const disp = q.dispositivos?.[0];
        if (disp) {
          totensTotal += 1;
          if (avaliarSaudeTotem(disp).status === 'online') totensOnline += 1;
          if (latestTotemRelease?.sha256) {
            const atualizado =
              disp.daemon_sha256 === latestTotemRelease.sha256 &&
              disp.daemon_version === latestTotemRelease.version;
            if (!atualizado) totensDesatualizados += 1;
          }
        }
      });
    });
    return { quadrasTotal, totensTotal, totensOnline, totensDesatualizados, arenasAtivas };
  }, [arenas, latestTotemRelease]);

  const arenaAtualModal = arenas.find((a) => a.id === arenaSelModal);
  const quadrasArenaModal = arenaAtualModal?.quadras || [];

  if (carregando || !autorizado) {
    return (
      <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center text-xs font-mono">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
          <span>Verificando credenciais de Super Admin...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-zinc-950 text-zinc-100 font-sans selection:bg-amber-500 selection:text-zinc-950 pb-20 safe-pb">
      {/* CABEÇALHO GLOBAL CONTEXTUAL (DARK NOC) */}
      <AppHeader theme="dark" activeRoute="admin" badge="NOC Super Admin" showLogout={true} />

      {/* TOAST FLUTUANTE */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-zinc-900 border border-amber-500/40 text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-2xl animate-fadeIn flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-400" />
          <span>{toast}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-7">
        {/* BARRA DE COMANDOS NOC */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white">
              Torre de Controle <span className="text-amber-500">Global</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Provisione arenas parceiras, monitore totens em tempo real e gerencie solicitações LGPD.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAcessoGerado(null);
                setModalNovaArena(true);
              }}
              className="text-xs font-black uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-zinc-950 px-4 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer"
            >
              + Nova Arena Parceira
            </button>
            <button
              type="button"
              onClick={() => {
                if (arenas.length > 0) {
                  setArenaSelModal(arenas[0].id);
                  setQuadraSelModal(arenas[0].quadras?.[0]?.id || '');
                }
                setModalPareamento(true);
              }}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-400 px-3.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <IconRadio className="w-3.5 h-3.5" />
              <span>Vincular Totem</span>
            </button>
            <button
              type="button"
              onClick={() => setModalFrota(true)}
              className="text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 px-3.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <span>Frota &amp; OTA</span>
              {resumoGlobal.totensDesatualizados > 0 && (
                <span className="text-[10px] font-black bg-amber-500 text-zinc-950 px-1.5 py-0.2 rounded-full">
                  {resumoGlobal.totensDesatualizados}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`text-xs font-bold px-3 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
                autoRefresh
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400'
              }`}
              title="Atualizar dados automaticamente a cada 30 segundos"
            >
              <span className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'}`} />
              <span>Auto 30s</span>
            </button>
            <Link
              href="/perfil?acao=senha"
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white px-3.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5"
              title="Alterar senha da conta NOC"
            >
              <IconShield className="w-3.5 h-3.5 text-amber-400" />
              <span>Alterar Senha</span>
            </Link>
            <button
              type="button"
              disabled={atualizando}
              onClick={recarregarDados}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-50"
            >
              {atualizando ? 'Atualizando...' : `↻ Atualizar${ultimaAtualizacao ? ` (${ultimaAtualizacao})` : ''}`}
            </button>
          </div>
        </div>

        {/* CARDS DE KPIs GLOBAIS */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
              Arenas Parceiras
            </span>
            <span className="text-3xl font-black text-white">{arenas.length}</span>
            <p className="text-[11px] text-zinc-400">
              {resumoGlobal.arenasAtivas} ativa(s) &bull; {arenas.length - resumoGlobal.arenasAtivas} pausada(s)
            </p>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
              Quadras Monitoradas
            </span>
            <span className="text-3xl font-black text-white">{resumoGlobal.quadrasTotal}</span>
            <p className="text-[11px] text-zinc-500">Cadastradas na rede</p>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
              Totens Online / Pareados
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-emerald-400">{resumoGlobal.totensOnline}</span>
              <span className="text-sm font-mono text-zinc-500">/ {resumoGlobal.totensTotal}</span>
            </div>
            <p className="text-[11px] text-zinc-500">Heartbeat &lt; 3 min</p>
          </div>

          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-5 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 block">
              Replays na Nuvem
            </span>
            <span className="text-3xl font-black text-amber-400">{totalReplays}</span>
            <p className="text-[11px] text-zinc-500">Vídeos ativos na rede</p>
          </div>
        </div>

        {/* CENTRAL LGPD COMPACTA */}
        <NocLgpdSection
          lgpdReplayId={lgpdReplayId}
          setLgpdReplayId={setLgpdReplayId}
          lgpdBuscando={lgpdBuscando}
          lgpdResultado={lgpdResultado}
          lgpdExcluindo={lgpdExcluindo}
          onBuscar={handleBuscarReplayLgpd}
          onExcluir={handleExcluirReplayLgpd}
        />

        {/* LISTA DE ARENAS, PLANOS E MONITORAMENTO DE HARDWARE */}
        <div className="bg-zinc-900/70 border border-zinc-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="p-5 sm:p-6 border-b border-zinc-800 space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
                  <IconBuilding className="w-4 h-4 text-amber-500" />
                  <span>Complexos Esportivos &bull; Planos e Saúde de Hardware</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  Contato direto com os gestores, saúde dos totens e gestão de cotas.
                </p>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  value={buscaArena}
                  onChange={(e) => setBuscaArena(e.target.value)}
                  placeholder="Buscar arena, cidade, gestor ou host_id..."
                  className="w-full sm:w-72 px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                />
                {arenasFiltradas.length > 0 && (
                  <button
                    type="button"
                    onClick={alternarTodasArenas}
                    className="px-3 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[11px] font-bold text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
                  >
                    {todasExpandidas ? 'Recolher' : 'Expandir todas'}
                  </button>
                )}
              </div>
            </div>

            {/* CHIPS DE FILTRO RÁPIDO DE SAÚDE */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-none">
              {[
                { id: 'todas', label: `Todas (${contagensFiltro.todas})`, corAtiva: 'bg-zinc-100 text-zinc-950 border-zinc-100' },
                { id: 'alertas', label: `Com Alertas (${contagensFiltro.alertas})`, corAtiva: 'bg-red-500/20 text-red-300 border-red-500/40' },
                { id: 'online', label: `100% Online (${contagensFiltro.online})`, corAtiva: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
                { id: 'pausadas', label: `Pausadas (${contagensFiltro.pausadas})`, corAtiva: 'bg-zinc-700 text-white border-zinc-600' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFiltroSaude(chip.id)}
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
          </div>

          <div className="divide-y divide-zinc-800/80">
            {arenasFiltradas.length === 0 ? (
              <div className="p-12 text-center text-xs text-zinc-500">
                Nenhuma arena encontrada com o filtro selecionado.
              </div>
            ) : (
              arenasFiltradas.map((arena) => {
                const limiteQuadras = arena.limite_quadras || 2;
                const totalQuadrasArena = arena.quadras?.length || 0;
                const pausada = arena.ativa === false;
                const saudeArena = analisarSaudeArena(arena);
                const expandida = Boolean(arenasExpandidas[arena.id]);
                const whatsappLimpo = limparTelefoneWhatsapp(arena.gestor_telefone);
                const quadrasLista = arena.quadras || [];
                const agrupamentoHost = expandida ? agruparQuadrasPorHost(quadrasLista) : null;

                return (
                  <div key={arena.id} className="p-4 sm:p-5 space-y-3 hover:bg-zinc-900/40 transition-colors">
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => alternarExpandirArena(arena.id)}
                            className="flex items-center gap-2 text-left group cursor-pointer"
                          >
                            <IconChevronDown
                              className={`w-4 h-4 text-zinc-500 group-hover:text-amber-400 transition-transform duration-200 shrink-0 ${
                                expandida ? 'rotate-180 text-amber-400' : ''
                              }`}
                            />
                            <h3 className="text-base font-black text-white uppercase group-hover:text-amber-400 transition-colors">
                              {arena.nome}
                            </h3>
                          </button>

                          {pausada ? (
                            <span className="text-[10px] font-mono font-bold uppercase bg-red-500/15 text-red-400 border border-red-500/30 px-2 py-0.5 rounded-md">
                              PAUSADA
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono font-bold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-md">
                              Ativa
                            </span>
                          )}
                          <span className="text-[10px] font-mono bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded-md">
                            {arena.cidade || 'Sem cidade'} {arena.estado ? `• ${arena.estado}` : ''}
                          </span>
                          <span className="text-[10px] font-mono font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-md">
                            Cota: {totalQuadrasArena}/{limiteQuadras}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded-md border border-zinc-800">
                            {arena.plano_nome || 'Plano Padrão'}
                          </span>

                          {/* Resumo de saúde no cabeçalho */}
                          {!pausada && totalQuadrasArena > 0 && (
                            <span
                              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                                saudeArena.temAlerta
                                  ? 'bg-red-500/10 text-red-300 border-red-500/30'
                                  : saudeArena.online > 0
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                  : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                              }`}
                            >
                              {saudeArena.online}/{totalQuadrasArena} Online
                              {saudeArena.cameraOff > 0 ? ` • ${saudeArena.cameraOff} Câm Off` : ''}
                              {saudeArena.offline > 0 ? ` • ${saudeArena.offline} Off` : ''}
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

                        {/* DADOS DE CONTATO DO GESTOR CRIADOR (E-MAIL + TELEFONE / WHATSAPP) */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-6 text-[11px]">
                          {arena.gestor_nome && (
                            <span className="text-zinc-400 font-semibold">
                              Gestor: <span className="text-zinc-200">{arena.gestor_nome}</span>
                            </span>
                          )}

                          {arena.gestor_email ? (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(arena.gestor_email);
                                exibirToast(`E-mail copiado: ${arena.gestor_email}`);
                              }}
                              title="Clique para copiar o e-mail do gestor"
                              className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-amber-400 transition-colors cursor-pointer bg-zinc-950/70 border border-zinc-800/80 px-2 py-0.5 rounded-lg"
                            >
                              <IconMail className="w-3 h-3 text-amber-400 shrink-0" />
                              <span className="font-mono text-[10px]">{arena.gestor_email}</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-zinc-500 font-mono">Sem e-mail vinculado</span>
                          )}

                          {arena.gestor_telefone ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(arena.gestor_telefone);
                                  exibirToast(`Telefone copiado: ${arena.gestor_telefone}`);
                                }}
                                title="Clique para copiar o telefone"
                                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white bg-zinc-950/70 border border-zinc-800/80 px-2 py-0.5 rounded-lg cursor-pointer"
                              >
                                <IconPhone className="w-3 h-3 text-zinc-400 shrink-0" />
                                <span className="font-mono text-[10px]">{arena.gestor_telefone}</span>
                              </button>
                              {whatsappLimpo && (
                                <a
                                  href={`https://api.whatsapp.com/send?phone=${whatsappLimpo}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-lg transition-colors"
                                >
                                  WhatsApp ↗
                                </a>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => abrirEditarArena(arena)}
                              className="text-[10px] text-zinc-500 hover:text-amber-400 underline cursor-pointer"
                            >
                              + Adicionar telefone
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 pl-6 lg:pl-0">
                        <button
                          type="button"
                          onClick={() => router.push(`/dashboard?arena=${arena.id}`)}
                          className="text-xs font-bold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          Dashboard ➔
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirEditarArena(arena)}
                          className="text-xs font-semibold text-zinc-300 hover:text-white bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          disabled={pausandoArenaId === arena.id}
                          onClick={() => handleAlternarPausaArena(arena)}
                          className={`text-xs font-semibold px-3 py-1.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                            pausada
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                              : 'bg-red-500/10 text-red-400 border-red-500/30 hover:bg-red-500/20'
                          }`}
                        >
                          {pausandoArenaId === arena.id
                            ? pausada
                              ? 'Reativando...'
                              : 'Pausando...'
                            : pausada
                              ? 'Reativar'
                              : 'Pausar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => router.push(`/arena/${arena.id}`)}
                          className="text-xs font-semibold text-zinc-400 hover:text-white bg-zinc-950 border border-zinc-800 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                        >
                          Feed
                        </button>
                      </div>
                    </div>

                    {/* QUADRAS & DISPOSITIVOS (ACORDEÃO EXPANSÍVEL, COM AGRUPAMENTO POR HOST QUANDO MULTI-CANAL) */}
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
                            onGerenciarToken={handleGerenciarTokenDisp}
                            onAbrirLogs={abrirLogsDispositivo}
                            onEditarRtsp={(disp) => {
                              setDispEditando(disp);
                              setEditCameraUrl('');
                            }}
                            onDesvincular={handleDesvincularDispositivo}
                            onAbrirPareamento={(aId, qId) => {
                              setArenaSelModal(aId);
                              setQuadraSelModal(qId);
                              setModalPareamento(true);
                            }}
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
                                  onClick={() => {
                                    navigator.clipboard?.writeText(grupo.hostId);
                                    exibirToast(`Host ID copiado: ${grupo.hostId}`);
                                  }}
                                  title={`Clique para copiar: ${grupo.hostId}`}
                                  className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 px-2.5 py-0.5 rounded-lg transition-colors cursor-pointer"
                                >
                                  <span>Raspberry Pi</span>
                                  <span className="text-zinc-500">&bull;</span>
                                  <span>{formatarHostCurto(grupo.hostId)}</span>
                                </button>
                                <span className="text-[10px] font-mono text-zinc-400">
                                  {grupo.quadras.length} canais compartilhando este host
                                </span>
                              </div>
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
                                  onGerenciarToken={handleGerenciarTokenDisp}
                                  onAbrirLogs={abrirLogsDispositivo}
                                  onEditarRtsp={(disp) => {
                                    setDispEditando(disp);
                                    setEditCameraUrl('');
                                  }}
                                  onDesvincular={handleDesvincularDispositivo}
                                  onAbrirPareamento={(aId, qId) => {
                                    setArenaSelModal(aId);
                                    setQuadraSelModal(qId);
                                    setModalPareamento(true);
                                  }}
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
                                  onGerenciarToken={handleGerenciarTokenDisp}
                                  onAbrirLogs={abrirLogsDispositivo}
                                  onEditarRtsp={(disp) => {
                                    setDispEditando(disp);
                                    setEditCameraUrl('');
                                  }}
                                  onDesvincular={handleDesvincularDispositivo}
                                  onAbrirPareamento={(aId, qId) => {
                                    setArenaSelModal(aId);
                                    setQuadraSelModal(qId);
                                    setModalPareamento(true);
                                  }}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </main>

      {/* MODAL 1: NOVA ARENA PARCEIRA + PROVISIONAMENTO DO GESTOR */}
      {modalNovaArena && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setModalNovaArena(false)}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-lg space-y-5 shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="font-black text-xs uppercase tracking-wider text-amber-400">
                {acessoGerado ? 'Arena Provisionada com Sucesso!' : 'Nova Arena Parceira + Gestor'}
              </h3>
              <button
                type="button"
                onClick={() => setModalNovaArena(false)}
                aria-label="Fechar modal"
                className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center text-xs cursor-pointer active:scale-95"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>

            {acessoGerado ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-zinc-950 border border-emerald-500/30 space-y-2 text-xs">
                  <p className="text-emerald-400 font-bold">
                    ✓ {acessoGerado.arena.nome} ativada!
                  </p>
                  <p className="text-zinc-300">
                    <strong>E-mail do Gestor:</strong> {acessoGerado.gestor.email}
                  </p>
                  {acessoGerado.gestor.contaExistente ? (
                    <p className="text-amber-300 text-[11px]">
                      Este e-mail já possuía conta (ex.: atleta). A arena foi vinculada ao mesmo login sem alterar a senha atual.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-zinc-300">
                        <strong>Link de Ativação Único:</strong>
                      </p>
                      <code className="block bg-zinc-900 px-2.5 py-1.5 rounded-lg text-amber-400 font-mono text-[11px] break-all select-all">
                        {acessoGerado.gestor.linkAtivacao || 'Convite gerado'}
                      </code>
                      <p className="text-[11px] text-zinc-400">
                        O gestor definirá sua própria senha (mín. 10 caracteres) ao abrir o link.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(montarMensagemCredenciais(acessoGerado));
                      exibirToast('Mensagem de acesso copiada!');
                    }}
                    className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs uppercase cursor-pointer"
                  >
                    Copiar Acesso
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const txt = encodeURIComponent(montarMensagemCredenciais(acessoGerado));
                      window.open(`https://api.whatsapp.com/send?text=${txt}`, '_blank', 'noopener,noreferrer');
                    }}
                    className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase cursor-pointer"
                  >
                    Enviar no WhatsApp
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setModalNovaArena(false);
                    router.push(`/dashboard?arena=${acessoGerado.arena.id}`);
                  }}
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider cursor-pointer"
                >
                  Abrir Dashboard da Nova Arena ➔
                </button>
              </div>
            ) : (
              <form onSubmit={handleCriarNovaArena} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                    Nome do Complexo Esportivo
                  </label>
                  <input
                    type="text"
                    required
                    value={novaArenaForm.nome}
                    onChange={(e) => setNovaArenaForm((p) => ({ ...p, nome: e.target.value }))}
                    placeholder="Ex: Arena Sunset Beach Tennis"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                      Cidade
                    </label>
                    <input
                      type="text"
                      required
                      value={novaArenaForm.cidade}
                      onChange={(e) => setNovaArenaForm((p) => ({ ...p, cidade: e.target.value }))}
                      placeholder="Campinas"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                      UF
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={2}
                      value={novaArenaForm.estado}
                      onChange={(e) =>
                        setNovaArenaForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white text-center uppercase focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                      Cota de Quadras
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={novaArenaForm.limite_quadras}
                      onChange={(e) => {
                        const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                        setNovaArenaForm((p) => ({
                          ...p,
                          limite_quadras: q,
                          plano_nome: `Plano ${q} ${q === 1 ? 'Quadra' : 'Quadras'}`,
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-zinc-400 mb-1">
                      Nome do Plano
                    </label>
                    <input
                      type="text"
                      required
                      value={novaArenaForm.plano_nome}
                      onChange={(e) => setNovaArenaForm((p) => ({ ...p, plano_nome: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-800 space-y-3">
                  <span className="block text-[10px] font-mono uppercase text-amber-400 font-bold">
                    Conta do Gestor (Dono da Arena)
                  </span>
                  <input
                    type="text"
                    value={novaArenaForm.nome_gestor}
                    onChange={(e) => setNovaArenaForm((p) => ({ ...p, nome_gestor: e.target.value }))}
                    placeholder="Nome do responsável (opcional)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="email"
                    required
                    value={novaArenaForm.email_gestor}
                    onChange={(e) => setNovaArenaForm((p) => ({ ...p, email_gestor: e.target.value }))}
                    placeholder="gestor@arena.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="tel"
                    value={novaArenaForm.telefone_gestor}
                    onChange={(e) => setNovaArenaForm((p) => ({ ...p, telefone_gestor: e.target.value }))}
                    placeholder="Telefone / WhatsApp do gestor (ex: (11) 99999-9999)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={criandoArena}
                  className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase tracking-wider disabled:opacity-50 cursor-pointer"
                >
                  {criandoArena ? 'Provisionando Arena...' : 'Criar Arena e Gerar Acesso ➔'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAIS DE EDIÇÃO DE ARENA, RTSP E PAREAMENTO MASTER */}
      <NocEditModals
        arenaEditando={arenaEditando}
        setArenaEditando={setArenaEditando}
        editArenaForm={editArenaForm}
        setEditArenaForm={setEditArenaForm}
        salvandoArena={salvandoArena}
        onSalvarEdicaoArena={handleSalvarEdicaoArena}
        dispEditando={dispEditando}
        setDispEditando={setDispEditando}
        editCameraUrl={editCameraUrl}
        setEditCameraUrl={setEditCameraUrl}
        salvandoDisp={salvandoDisp}
        onSalvarCameraDisp={handleSalvarCameraDisp}
        modalPareamento={modalPareamento}
        setModalPareamento={setModalPareamento}
        arenas={arenas}
        arenaSelModal={arenaSelModal}
        setArenaSelModal={setArenaSelModal}
        quadraSelModal={quadraSelModal}
        setQuadraSelModal={setQuadraSelModal}
        quadrasArenaModal={quadrasArenaModal}
        codigoTotem={codigoTotem}
        setCodigoTotem={setCodigoTotem}
        cameraUrlParear={cameraUrlParear}
        setCameraUrlParear={setCameraUrlParear}
        ativandoTotem={ativandoTotem}
        onAtivarTotemMaster={handleAtivarTotemMaster}
      />

      {/* MODAL DE LOGS / TELEMETRIA DE ERROS DO TOTEM */}
      <NocLogsModal
        dispLogs={dispLogs}
        onClose={() => setDispLogs(null)}
        logs={logsTotem}
        carregando={carregandoLogs}
        aviso={avisoLogs}
        limpando={limpandoLogs}
        onRecarregar={() => dispLogs && abrirLogsDispositivo(dispLogs, dispLogs.quadraNome)}
        onLimpar={limparLogsDispositivo}
      />

      <NocFleetModal
        aberto={modalFrota}
        onClose={() => setModalFrota(false)}
        arenas={arenas}
        latestTotemRelease={latestTotemRelease}
        resumoGlobal={resumoGlobal}
        onAtualizado={recarregarDados}
      />

      {/* MODAL DE EXIBIÇÃO ÚNICA DO NOVO TOKEN ROTACIONADO */}
      {tokenRotacionadoModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setTokenRotacionadoModal(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="bg-zinc-900 border border-emerald-500/40 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="font-black text-xs uppercase tracking-wider text-emerald-400">
                Novo Token Gerado (Exibição Única)
              </h3>
              <button
                type="button"
                onClick={() => setTokenRotacionadoModal(null)}
                aria-label="Fechar modal"
                className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center text-xs cursor-pointer"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-zinc-300 leading-relaxed">
              Copie agora o novo token abaixo e atualize <code className="text-amber-400">/etc/foxreplay/config.json</code> no Raspberry Pi. Por segurança, ele não será exibido novamente.
            </p>
            <code className="block p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-amber-400 break-all select-all">
              {tokenRotacionadoModal.novoToken}
            </code>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(tokenRotacionadoModal.novoToken);
                  exibirToast('Novo token copiado!');
                }}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs uppercase cursor-pointer"
              >
                Copiar Token
              </button>
              <button
                type="button"
                onClick={() => setTokenRotacionadoModal(null)}
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-bold text-xs uppercase cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
