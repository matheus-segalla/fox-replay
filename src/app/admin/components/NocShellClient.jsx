'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { fetchComToken } from '@/lib/apiClient';
import AppHeader from '@/components/AppHeader';
import NocKpiStrip from './NocKpiStrip';
import NocFilterBar from './NocFilterBar';
import NocArenaRow from './NocArenaRow';
import NocPagination from './NocPagination';
import NocConfirmModal from './NocConfirmModal';
import NocCreateArenaModal from './NocCreateArenaModal';
import NocTokenModal from './NocTokenModal';
import NocAuditModal from './NocAuditModal';
import NocLgpdSection from './NocLgpdSection';
import NocEditModals from './NocEditModals';
import NocLogsModal from './NocLogsModal';
import NocFleetModal from './NocFleetModal';
import NocBrandingModal from './NocBrandingModal';

const IconRadio = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <circle cx="12" cy="12" r="2" />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M16.24 7.76a6 6 0 010 8.49m-8.48-.01a6 6 0 010-8.49m11.31-2.82a10 10 0 010 14.14m-14.14 0a10 10 0 010-14.14"
    />
  </svg>
);

const IconShield = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

const INITIAL_NOVA_ARENA = {
  nome: '',
  cidade: '',
  estado: 'SP',
  limite_quadras: 2,
  plano_nome: 'Plano 2 Quadras',
  nome_gestor: '',
  email_gestor: '',
  telefone_gestor: '',
};

export default function NocShellClient() {
  const router = useRouter();

  // Estado principal paginado
  const [carregandoInicial, setCarregandoInicial] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [erroConexao, setErroConexao] = useState(null);
  const [arenas, setArenas] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 15,
    totalItems: 0,
    totalPages: 1,
  });
  const [resumoGlobal, setResumoGlobal] = useState(null);
  const [contagensFiltro, setContagensFiltro] = useState({
    todas: 0,
    alertas: 0,
    online: 0,
    desatualizadas: 0,
    sem_totem: 0,
    pausadas: 0,
  });
  const [totalReplays, setTotalReplays] = useState(0);
  const [latestTotemRelease, setLatestTotemRelease] = useState(null);

  // Filtros, busca (com debounce), ordenação e paginação
  const [buscaArena, setBuscaArena] = useState('');
  const [buscaDebounced, setBuscaDebounced] = useState('');
  const [filtroSaude, setFiltroSaude] = useState('todas');
  const [ordenacao, setOrdenacao] = useState('alertas_primeiro');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [arenasExpandidas, setArenasExpandidas] = useState({});
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState('');
  const [toast, setToast] = useState(null);

  // Catálogo leve para seletores de modais (independente da página atual)
  const [arenasOptions, setArenasOptions] = useState([]);
  const [quadrasArenaModal, setQuadrasArenaModal] = useState([]);
  const [carregandoQuadrasModal, setCarregandoQuadrasModal] = useState(false);

  // Modais
  const [modalFrota, setModalFrota] = useState(false);
  const [modalBranding, setModalBranding] = useState(false);
  const [modalLgpd, setModalLgpd] = useState(false);
  const [modalAuditoria, setModalAuditoria] = useState(false);
  const [confirmModal, setConfirmModal] = useState(null);

  // Modal Nova Arena + Gestor
  const [modalNovaArena, setModalNovaArena] = useState(false);
  const [novaArenaForm, setNovaArenaForm] = useState(INITIAL_NOVA_ARENA);
  const [criandoArena, setCriandoArena] = useState(false);
  const [acessoGerado, setAcessoGerado] = useState(null);

  // Modal Editar Arena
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

  // Modal Editar RTSP
  const [dispEditando, setDispEditando] = useState(null);
  const [editCameraUrl, setEditCameraUrl] = useState('');
  const [salvandoDisp, setSalvandoDisp] = useState(false);

  // Modal Logs / Terminal
  const [dispLogs, setDispLogs] = useState(null);
  const [abaLogsInicial, setAbaLogsInicial] = useState('logs');
  const [comandoInicialTerminal, setComandoInicialTerminal] = useState(null);
  const [logsTotem, setLogsTotem] = useState([]);
  const [carregandoLogs, setCarregandoLogs] = useState(false);
  const [avisoLogs, setAvisoLogs] = useState('');
  const [limpandoLogs, setLimpandoLogs] = useState(false);

  // Estados de loading por item
  const [pausandoArenaId, setPausandoArenaId] = useState(null);
  const [excluindoArenaId, setExcluindoArenaId] = useState(null);
  const [desvinculandoDispId, setDesvinculandoDispId] = useState(null);
  const [rotacionandoDispId, setRotacionandoDispId] = useState(null);
  const [tokenRotacionadoModal, setTokenRotacionadoModal] = useState(null);

  // Central LGPD
  const [lgpdReplayId, setLgpdReplayId] = useState('');
  const [lgpdBuscando, setLgpdBuscando] = useState(false);
  const [lgpdResultado, setLgpdResultado] = useState(null);
  const [lgpdExcluindo, setLgpdExcluindo] = useState(false);

  const toastTimeoutRef = useRef(null);
  const fetchAbortRef = useRef(null);

  const exibirToast = useCallback((msg) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToast(null);
      toastTimeoutRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (fetchAbortRef.current) fetchAbortRef.current.abort();
    };
  }, []);

  // Debounce da busca textual (300ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscaDebounced(buscaArena.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [buscaArena]);

  const carregarDados = useCallback(
    async ({ forceRefresh = false } = {}) => {
      if (fetchAbortRef.current) fetchAbortRef.current.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      setAtualizando(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          status: filtroSaude,
          sort: ordenacao,
        });
        if (buscaDebounced) params.set('q', buscaDebounced);
        if (forceRefresh) params.set('refresh', '1');

        const json = await fetchComToken(`/api/admin/arenas?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        const listaArenas = json?.arenas || [];
        setArenas(listaArenas);
        setPagination(
          json?.pagination || {
            page,
            pageSize,
            totalItems: listaArenas.length,
            totalPages: 1,
          }
        );
        if (json?.resumoGlobal) setResumoGlobal(json.resumoGlobal);
        if (json?.contagensFiltro) setContagensFiltro(json.contagensFiltro);
        setTotalReplays(json?.totalReplays || 0);
        setLatestTotemRelease(json?.latestTotemRelease || null);
        setUltimaAtualizacao(new Date().toLocaleTimeString('pt-BR'));
        setErroConexao(null);

        // Se a página atual ficou além do totalPages (ex.: após filtro/pausa), volta para última página válida
        if (json?.pagination?.totalPages && page > json.pagination.totalPages) {
          setPage(json.pagination.totalPages);
        }

        // Conveniência inicial: se houver até 4 arenas no total e nada expandido, expande por padrão
        setArenasExpandidas((prev) => {
          if (Object.keys(prev).length > 0 || listaArenas.length > 4) return prev;
          const inicial = {};
          listaArenas.forEach((a) => {
            inicial[a.id] = true;
          });
          return inicial;
        });
      } catch (e) {
        if (e?.name === 'AbortError') return;
        console.error('Erro ao carregar NOC:', e);
        setErroConexao(e?.message || 'Falha ao sincronizar com o servidor NOC.');
      } finally {
        if (fetchAbortRef.current === controller) {
          setAtualizando(false);
          setCarregandoInicial(false);
        }
      }
    },
    [page, pageSize, filtroSaude, ordenacao, buscaDebounced]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      carregarDados();
    }, 0);
    return () => clearTimeout(timer);
  }, [carregarDados]);

  // Auto-refresh opcional (30s) pausando quando a aba está oculta
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      carregarDados();
    }, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, carregarDados]);

  // Fechar modais com Escape (limpando estados sensíveis)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (confirmModal) {
        setConfirmModal(null);
        return;
      }
      setModalPareamento(false);
      setModalNovaArena(false);
      setAcessoGerado(null);
      setArenaEditando(null);
      setDispEditando(null);
      setDispLogs(null);
      setModalFrota(false);
      setModalLgpd(false);
      setModalAuditoria(false);
      setTokenRotacionadoModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmModal]);

  // Carrega catálogo leve de todas as arenas sob demanda (para Pareamento / Frota)
  const carregarCatalogoArenas = useCallback(async () => {
    try {
      const json = await fetchComToken('/api/admin/arenas?mode=options', {
        cache: 'no-store',
      });
      const opts = json?.options || [];
      setArenasOptions(opts);
      return opts;
    } catch {
      return arenasOptions;
    }
  }, [arenasOptions]);

  const carregarQuadrasDaArenaModal = useCallback(async (arenaId, preferQuadraId = '') => {
    if (!arenaId) {
      setQuadrasArenaModal([]);
      setQuadraSelModal('');
      return;
    }
    setCarregandoQuadrasModal(true);
    try {
      const json = await fetchComToken(
        `/api/admin/arenas?mode=options&arenaId=${encodeURIComponent(arenaId)}`,
        { cache: 'no-store' }
      );
      const lista = json?.quadras || [];
      setQuadrasArenaModal(lista);
      if (preferQuadraId && lista.some((q) => q.id === preferQuadraId)) {
        setQuadraSelModal(preferQuadraId);
      } else {
        setQuadraSelModal(lista[0]?.id || '');
      }
    } catch {
      setQuadrasArenaModal([]);
      setQuadraSelModal('');
    } finally {
      setCarregandoQuadrasModal(false);
    }
  }, []);

  const abrirModalPareamento = async (arenaIdInicial = '', quadraIdInicial = '') => {
    setModalPareamento(true);
    const opts = await carregarCatalogoArenas();
    const alvoArena = arenaIdInicial || opts[0]?.id || arenas[0]?.id || '';
    setArenaSelModal(alvoArena);
    if (alvoArena) {
      await carregarQuadrasDaArenaModal(alvoArena, quadraIdInicial);
    }
  };

  const abrirModalFrota = async () => {
    setModalFrota(true);
    await carregarCatalogoArenas();
  };

  // 1. Criar Nova Arena + Gestor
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
      setNovaArenaForm(INITIAL_NOVA_ARENA);
      await carregarDados({ forceRefresh: true });
      exibirToast('Nova Arena Parceira provisionada com sucesso!');
    } catch (err) {
      exibirToast(err.message || 'Falha ao cadastrar arena.');
    } finally {
      setCriandoArena(false);
    }
  };

  // 2. Editar Arena / Pausa Suave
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
      await carregarDados({ forceRefresh: true });
      exibirToast('Arena e plano atualizados com sucesso!');
    } catch (err) {
      exibirToast(err.message || 'Erro ao salvar arena.');
    } finally {
      setSalvandoArena(false);
    }
  };

  const handleAlternarPausaArena = (arena) => {
    const reativar = arena.ativa === false;
    setConfirmModal({
      titulo: reativar ? 'Reativar Arena' : 'Pausar Arena (Pausa Suave)',
      descricao: reativar
        ? `Reativar a arena "${arena.nome}"? Ela voltará a aparecer no portal público e aceitar operação normal.`
        : `Pausar a arena "${arena.nome}"? Ela ficará oculta no portal público até ser reativada.`,
      confirmLabel: reativar ? 'Reativar' : 'Pausar Arena',
      tone: reativar ? 'warning' : 'danger',
      onConfirm: async () => {
        setPausandoArenaId(arena.id);
        try {
          await fetchComToken('/api/admin/arenas', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: arena.id, ativa: reativar }),
          });
          await carregarDados({ forceRefresh: true });
          exibirToast(
            reativar
              ? `Arena "${arena.nome}" reativada!`
              : `Arena "${arena.nome}" pausada (pausa suave).`
          );
        } catch (err) {
          exibirToast(err.message || 'Falha ao alterar status da arena.');
        } finally {
          setPausandoArenaId(null);
        }
      },
    });
  };

  const handleExcluirArena = (arena) => {
    if (!arena?.id) return;
    const totalQuadras = Array.isArray(arena.quadras) ? arena.quadras.length : 0;
    const totalTotens = (arena.quadras || []).reduce(
      (acc, q) => acc + (Array.isArray(q.dispositivos) ? q.dispositivos.length : 0),
      0
    );

    setConfirmModal({
      titulo: 'Excluir Arena Permanentemente',
      descricao: `Esta ação exclui permanentemente a arena "${arena.nome}", suas quadras, totens vinculados, gravações e mídias no Storage/R2. A conta de login do gestor será preservada. Não pode ser desfeita.`,
      detalhe: `Arena: ${arena.nome}${arena.cidade ? ` (${arena.cidade}${arena.estado ? `/${arena.estado}` : ''})` : ''} · ${totalQuadras} quadra(s) · ${totalTotens} totem(ns) · ID: ${arena.id}`,
      confirmLabel: 'Excluir Arena',
      tone: 'danger',
      confirmWord: 'excluir',
      onConfirm: async () => {
        setExcluindoArenaId(arena.id);
        try {
          await fetchComToken('/api/admin/arenas', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: arena.id, confirmacao: 'excluir' }),
          });

          setArenaEditando((prev) => (prev?.id === arena.id ? null : prev));
          setArenasExpandidas((prev) => {
            if (!(arena.id in prev)) return prev;
            const copia = { ...prev };
            delete copia[arena.id];
            return copia;
          });
          setArenasOptions((prev) => prev.filter((opt) => opt.id !== arena.id));

          await carregarDados({ forceRefresh: true });
          exibirToast(`Arena "${arena.nome}" excluída permanentemente!`);
        } catch (err) {
          exibirToast(err.message || 'Erro ao excluir arena.');
        } finally {
          setExcluindoArenaId(null);
        }
      },
    });
  };

  // 3. Pareamento Master via Route Handler seguro (com rate limit e auditoria)
  const handleAtivarTotemMaster = async (e) => {
    e.preventDefault();
    if (!quadraSelModal || !codigoTotem.trim()) {
      exibirToast('Selecione a quadra e informe o código da TV.');
      return;
    }
    setAtivandoTotem(true);
    try {
      await fetchComToken('/api/admin/dispositivos/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: codigoTotem.trim(),
          quadra_id: quadraSelModal,
          camera_url: cameraUrlParear.trim() || null,
        }),
      });

      exibirToast('Totem vinculado com sucesso!');
      setModalPareamento(false);
      setCodigoTotem('');
      setCameraUrlParear('');
      await carregarDados({ forceRefresh: true });
    } catch (err) {
      exibirToast(err.message || 'Erro ao vincular totem.');
    } finally {
      setAtivandoTotem(false);
    }
  };

  // 4. Editar RTSP, Token e Desvincular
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
      await carregarDados({ forceRefresh: true });
      exibirToast('URL RTSP atualizada! O totem sincronizará no próximo heartbeat (até 60s).');
    } catch (err) {
      exibirToast(err.message || 'Erro ao atualizar câmera.');
    } finally {
      setSalvandoDisp(false);
    }
  };

  const handleGerenciarTokenDisp = (disp, acao, quadraNome = '') => {
    const revogar = acao === 'revogar';
    setConfirmModal({
      titulo: revogar ? 'Revogar Token do Totem' : 'Rotacionar Token do Totem',
      descricao: revogar
        ? 'O totem perderá acesso à API imediatamente até ser rotacionado ou repareado.'
        : 'O token anterior deixará de funcionar imediatamente e será necessário atualizar o config.json do Raspberry Pi.',
      detalhe: quadraNome ? `Alvo: ${quadraNome} (${disp.token_sufixo ? `...${disp.token_sufixo}` : 'sem token'})` : undefined,
      confirmLabel: revogar ? 'Revogar Token' : 'Rotacionar Token',
      tone: revogar ? 'danger' : 'warning',
      onConfirm: async () => {
        setRotacionandoDispId(disp.id);
        try {
          const json = await fetchComToken('/api/admin/dispositivos/rotate-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: disp.id, acao }),
          });

          if (!revogar && json?.novo_token) {
            setTokenRotacionadoModal({
              dispositivoId: disp.id,
              novoToken: json.novo_token,
              tokenSufixo: json.token_sufixo,
            });
          } else {
            exibirToast('Token revogado com sucesso.');
          }
          await carregarDados({ forceRefresh: true });
        } catch (err) {
          exibirToast(err.message || 'Falha ao atualizar token do dispositivo.');
        } finally {
          setRotacionandoDispId(null);
        }
      },
    });
  };

  const handleDesvincularDispositivo = (disp, quadraNome = '') => {
    setConfirmModal({
      titulo: 'Desvincular Totem da Quadra',
      descricao:
        'O equipamento deixará de enviar vídeos imediatamente e a quadra ficará livre para um novo pareamento.',
      detalhe: quadraNome ? `Quadra: ${quadraNome}` : undefined,
      confirmLabel: 'Desvincular',
      tone: 'danger',
      onConfirm: async () => {
        setDesvinculandoDispId(disp.id);
        try {
          await fetchComToken(`/api/admin/dispositivos?id=${encodeURIComponent(disp.id)}`, {
            method: 'DELETE',
          });
          await carregarDados({ forceRefresh: true });
          exibirToast('Totem desvinculado! A quadra está livre para novo pareamento.');
        } catch (err) {
          exibirToast(err.message || 'Erro ao desvincular totem.');
        } finally {
          setDesvinculandoDispId(null);
        }
      },
    });
  };

  // 5. Central LGPD
  const handleBuscarReplayLgpd = async (e) => {
    if (e?.preventDefault) e.preventDefault();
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

  const handleExcluirReplayLgpd = () => {
    if (!lgpdResultado) return;
    setConfirmModal({
      titulo: 'Exclusão Permanente (LGPD)',
      descricao:
        'Esta ação remove o replay permanentemente do banco de dados e apaga todos os arquivos de vídeo/thumbnail no Storage. Não pode ser desfeita.',
      detalhe: `Replay UUID: ${lgpdResultado.id}`,
      confirmLabel: 'Excluir Permanentemente',
      tone: 'danger',
      confirmWord: 'EXCLUIR',
      onConfirm: async () => {
        setLgpdExcluindo(true);
        try {
          await fetchComToken(`/api/replays/${encodeURIComponent(lgpdResultado.id)}`, {
            method: 'DELETE',
          });
          setLgpdResultado(null);
          setLgpdReplayId('');
          await carregarDados({ forceRefresh: true });
          exibirToast('Replay removido permanentemente do banco e do Storage!');
        } catch (err) {
          exibirToast(err.message || 'Erro na exclusão LGPD.');
        } finally {
          setLgpdExcluindo(false);
        }
      },
    });
  };

  // 6. Logs / Terminal Remoto
  const abrirLogsDispositivo = async (disp, quadraNome, aba = 'logs', comandoInicial = null) => {
    setAbaLogsInicial(aba);
    setComandoInicialTerminal(comandoInicial);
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
      await carregarDados({ forceRefresh: true });
    } catch (err) {
      exibirToast(err.message || 'Erro ao limpar logs.');
    } finally {
      setLimpandoLogs(false);
    }
  };

  const todasExpandidas =
    arenas.length > 0 && arenas.every((a) => Boolean(arenasExpandidas[a.id]));

  const alternarExpandirArena = (id) => {
    setArenasExpandidas((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const alternarTodasArenas = () => {
    if (todasExpandidas) {
      setArenasExpandidas({});
    } else {
      const novo = {};
      arenas.forEach((a) => {
        novo[a.id] = true;
      });
      setArenasExpandidas(novo);
    }
  };

  const copiarTexto = (texto, msgToast) => {
    navigator.clipboard?.writeText(texto);
    exibirToast(msgToast);
  };

  const totensDesatualizados = resumoGlobal?.totensDesatualizados || 0;

  return (
    <div className="min-h-dvh bg-zinc-950 text-zinc-100 font-sans selection:bg-amber-500 selection:text-zinc-950 pb-20 safe-pb">
      <AppHeader
        theme="dark"
        activeRoute="admin"
        badge="NOC Super Admin"
        showLogout={true}
        maxWidthClass="max-w-7xl"
        retractable={false}
      />

      {/* TOAST FLUTUANTE */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[70] bg-zinc-900 border border-amber-500/40 text-white text-xs font-medium px-4 py-2.5 rounded-full shadow-2xl animate-fadeIn flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-400" />
          <span>{toast}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* CABEÇALHO OPERACIONAL */}
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white">
              Torre de Controle <span className="text-amber-500">Global</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Monitoramento escalável de arenas, saúde de totens em tempo real, atualizações OTA e governança LGPD.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* AÇÕES PRIMÁRIAS */}
            <button
              type="button"
              onClick={() => {
                setAcessoGerado(null);
                setModalNovaArena(true);
              }}
              className="text-xs font-black uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-zinc-950 px-4 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer"
            >
              + Nova Arena
            </button>
            <button
              type="button"
              onClick={() => abrirModalPareamento()}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-400 px-3.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <IconRadio />
              <span>Vincular Totem</span>
            </button>
            <button
              type="button"
              onClick={abrirModalFrota}
              className="text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 px-3.5 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <span>Frota &amp; OTA</span>
              {totensDesatualizados > 0 && (
                <span className="text-[10px] font-black bg-amber-500 text-zinc-950 px-1.5 py-0.2 rounded-full">
                  {totensDesatualizados}
                </span>
              )}
            </button>

            <span className="hidden sm:inline-block h-6 w-px bg-zinc-800 mx-0.5" />

            {/* GOVERNANÇA */}
            <button
              type="button"
              onClick={() => setModalBranding(true)}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-amber-300 px-3 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
              title="Substituir logo da Fox Replay exibida nos vídeos"
            >
              <span>Marca / Logo</span>
            </button>
            <button
              type="button"
              onClick={() => setModalLgpd(true)}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-red-300 px-3 py-2.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <IconShield className="w-3.5 h-3.5 text-red-400" />
              <span>LGPD</span>
            </button>
            <button
              type="button"
              onClick={() => setModalAuditoria(true)}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white px-3 py-2.5 rounded-xl transition-all cursor-pointer"
            >
              Auditoria
            </button>

            <span className="hidden sm:inline-block h-6 w-px bg-zinc-800 mx-0.5" />

            {/* CONTROLE DE TELEMETRIA */}
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`text-xs font-bold px-3 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 ${
                autoRefresh
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400'
              }`}
              title="Atualizar automaticamente a cada 30 segundos"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoRefresh ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-600'
                }`}
              />
              <span>Auto 30s</span>
            </button>
            <button
              type="button"
              disabled={atualizando}
              onClick={() => carregarDados({ forceRefresh: true })}
              className="text-xs font-bold bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-50"
            >
              {atualizando
                ? 'Atualizando...'
                : `↻${ultimaAtualizacao ? ` ${ultimaAtualizacao}` : ' Atualizar'}`}
            </button>
          </div>
        </div>

        {/* BANNER VISÍVEL EM CASO DE ERRO DE SINCRONIZAÇÃO */}
        {erroConexao && (
          <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn">
            <div className="text-xs text-red-200">
              <strong className="text-red-400 uppercase mr-1.5">Falha de sincronização:</strong>
              <span>{erroConexao}</span>
            </div>
            <button
              type="button"
              onClick={() => carregarDados({ forceRefresh: true })}
              className="px-3.5 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-bold text-red-200 cursor-pointer shrink-0"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {/* FAIXA DE KPIs CLICÁVEIS */}
        <NocKpiStrip
          resumoGlobal={resumoGlobal}
          totalReplays={totalReplays}
          filtroSaude={filtroSaude}
          onSelecionarFiltro={(novoFiltro) => {
            setFiltroSaude(novoFiltro);
            setPage(1);
          }}
          onAbrirFrota={abrirModalFrota}
        />

        {/* PAINEL PRINCIPAL PAGINADO DE ARENAS & HARDWARE */}
        <section className="bg-zinc-900/70 border border-zinc-800 rounded-3xl overflow-hidden shadow-xl">
          <NocFilterBar
            buscaArena={buscaArena}
            onChangeBusca={setBuscaArena}
            filtroSaude={filtroSaude}
            onChangeFiltro={(novo) => {
              setFiltroSaude(novo);
              setPage(1);
            }}
            contagensFiltro={contagensFiltro}
            ordenacao={ordenacao}
            onChangeOrdenacao={(novaOrd) => {
              setOrdenacao(novaOrd);
              setPage(1);
            }}
            pageSize={pageSize}
            onChangePageSize={(novoTam) => {
              setPageSize(novoTam);
              setPage(1);
            }}
            temItensNaPagina={arenas.length > 0}
            todasExpandidas={todasExpandidas}
            onAlternarTodas={alternarTodasArenas}
            carregandoLista={atualizando}
          />

          <div className="divide-y divide-zinc-800/80">
            {carregandoInicial ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-20 rounded-2xl bg-zinc-950/70 border border-zinc-800/60 animate-pulse"
                  />
                ))}
              </div>
            ) : arenas.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <p className="text-xs font-bold text-zinc-300">
                  Nenhuma arena encontrada com os filtros atuais.
                </p>
                {(buscaArena || filtroSaude !== 'todas') && (
                  <button
                    type="button"
                    onClick={() => {
                      setBuscaArena('');
                      setFiltroSaude('todas');
                      setPage(1);
                    }}
                    className="text-xs font-bold text-amber-400 hover:underline cursor-pointer"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            ) : (
              arenas.map((arena) => (
                <NocArenaRow
                  key={arena.id}
                  arena={arena}
                  expandida={Boolean(arenasExpandidas[arena.id])}
                  onAlternarExpandir={alternarExpandirArena}
                  latestTotemRelease={latestTotemRelease}
                  pausandoArenaId={pausandoArenaId}
                  excluindoArenaId={excluindoArenaId}
                  rotacionandoDispId={rotacionandoDispId}
                  desvinculandoDispId={desvinculandoDispId}
                  onAbrirDashboard={(id) => router.push(`/dashboard?arena=${id}`)}
                  onAbrirFeed={(id) => router.push(`/arena/${id}`)}
                  onEditarArena={abrirEditarArena}
                  onAlternarPausa={handleAlternarPausaArena}
                  onExcluirArena={handleExcluirArena}
                  onAbrirPareamentoArena={(aId, qId) => abrirModalPareamento(aId, qId)}
                  onGerenciarToken={handleGerenciarTokenDisp}
                  onAbrirLogs={(disp, qNome) => abrirLogsDispositivo(disp, qNome, 'logs')}
                  onAbrirTerminal={(disp, qNome, cmdInicial = null) =>
                    abrirLogsDispositivo(disp, qNome, 'terminal', cmdInicial)
                  }
                  onEditarRtsp={(disp) => {
                    setDispEditando(disp);
                    setEditCameraUrl('');
                  }}
                  onDesvincular={handleDesvincularDispositivo}
                  onCopiarTexto={copiarTexto}
                />
              ))
            )}
          </div>

          <NocPagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            totalPages={pagination.totalPages}
            carregando={atualizando}
            onChangePage={(novaPagina) => {
              setPage(novaPagina);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </section>
      </main>

      {/* MODAIS */}
      <NocCreateArenaModal
        aberto={modalNovaArena}
        onClose={() => {
          setModalNovaArena(false);
          setAcessoGerado(null);
        }}
        form={novaArenaForm}
        setForm={setNovaArenaForm}
        criando={criandoArena}
        acessoGerado={acessoGerado}
        onSubmit={handleCriarNovaArena}
        onCopiarToast={exibirToast}
        onAbrirDashboardNovaArena={(id) => {
          setModalNovaArena(false);
          setAcessoGerado(null);
          router.push(`/dashboard?arena=${id}`);
        }}
      />

      <NocEditModals
        arenaEditando={arenaEditando}
        setArenaEditando={setArenaEditando}
        editArenaForm={editArenaForm}
        setEditArenaForm={setEditArenaForm}
        salvandoArena={salvandoArena}
        onSalvarEdicaoArena={handleSalvarEdicaoArena}
        excluindoArenaId={excluindoArenaId}
        onExcluirArena={handleExcluirArena}
        dispEditando={dispEditando}
        setDispEditando={setDispEditando}
        editCameraUrl={editCameraUrl}
        setEditCameraUrl={setEditCameraUrl}
        salvandoDisp={salvandoDisp}
        onSalvarCameraDisp={handleSalvarCameraDisp}
        modalPareamento={modalPareamento}
        setModalPareamento={setModalPareamento}
        arenasOptions={arenasOptions}
        arenaSelModal={arenaSelModal}
        onSelecionarArenaModal={(val) => {
          setArenaSelModal(val);
          carregarQuadrasDaArenaModal(val);
        }}
        quadraSelModal={quadraSelModal}
        setQuadraSelModal={setQuadraSelModal}
        quadrasArenaModal={quadrasArenaModal}
        carregandoQuadrasModal={carregandoQuadrasModal}
        codigoTotem={codigoTotem}
        setCodigoTotem={setCodigoTotem}
        cameraUrlParear={cameraUrlParear}
        setCameraUrlParear={setCameraUrlParear}
        ativandoTotem={ativandoTotem}
        onAtivarTotemMaster={handleAtivarTotemMaster}
      />

      <NocLogsModal
        dispLogs={dispLogs}
        abaInicial={abaLogsInicial}
        comandoInicial={comandoInicialTerminal}
        onConsumirComandoInicial={() => setComandoInicialTerminal(null)}
        onClose={() => {
          setDispLogs(null);
          setComandoInicialTerminal(null);
        }}
        logs={logsTotem}
        carregando={carregandoLogs}
        aviso={avisoLogs}
        limpando={limpandoLogs}
        onRecarregar={() =>
          dispLogs && abrirLogsDispositivo(dispLogs, dispLogs.quadraNome, abaLogsInicial)
        }
        onLimpar={limparLogsDispositivo}
        onRequestConfirm={setConfirmModal}
      />

      <NocFleetModal
        aberto={modalFrota}
        onClose={() => setModalFrota(false)}
        arenasOptions={arenasOptions}
        latestTotemRelease={latestTotemRelease}
        resumoGlobal={resumoGlobal}
        onAtualizado={() => carregarDados({ forceRefresh: true })}
        onRequestConfirm={setConfirmModal}
      />

      <NocLgpdSection
        aberto={modalLgpd}
        onClose={() => setModalLgpd(false)}
        lgpdReplayId={lgpdReplayId}
        setLgpdReplayId={setLgpdReplayId}
        lgpdBuscando={lgpdBuscando}
        lgpdResultado={lgpdResultado}
        lgpdExcluindo={lgpdExcluindo}
        onBuscar={handleBuscarReplayLgpd}
        onExcluir={handleExcluirReplayLgpd}
      />

      <NocAuditModal aberto={modalAuditoria} onClose={() => setModalAuditoria(false)} />

      <NocBrandingModal
        aberto={modalBranding}
        onClose={() => setModalBranding(false)}
        onToast={exibirToast}
        onRequestConfirm={setConfirmModal}
      />

      <NocTokenModal
        tokenInfo={tokenRotacionadoModal}
        onClose={() => setTokenRotacionadoModal(null)}
        onCopiar={(tok) => copiarTexto(tok, 'Novo token copiado!')}
      />

      {confirmModal && (
        <NocConfirmModal config={confirmModal} onClose={() => setConfirmModal(null)} />
      )}
    </div>
  );
}
