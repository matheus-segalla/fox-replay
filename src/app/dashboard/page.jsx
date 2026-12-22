'use client';

import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { isSuperAdmin, validarUrlHttp, montarUrlWhatsAppSuporte } from '../../lib/auth';
import { isOptimizableImageUrl } from '@/lib/validators';
import { fetchComToken } from '../../lib/apiClient';

const QRCodeSVG = dynamic(
  () => import('qrcode.react').then((mod) => mod.QRCodeSVG),
  {
    ssr: false,
    loading: () => <div className="w-[118px] h-[118px] rounded-lg bg-zinc-100 animate-pulse" />,
  }
);
import { getArenaAtivaId, setArenaAtivaId, clearArenaAtivaId } from '../../lib/storage';
import AppHeader from '@/components/AppHeader';
import ImageUploadField from '@/components/ImageUploadField';
import CustomSelect from '@/components/CustomSelect';
import { IconBuilding } from '@/components/icons';
import ArenaMetricsCard from './components/ArenaMetricsCard';
import ArenaSponsorsCard from './components/ArenaSponsorsCard';
import ModerationModal from './components/ModerationModal';
import QrPrintFlyer from './components/QrPrintFlyer';

const IconSettings = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconFilm = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <rect x="2" y="2" width="20" height="20" rx="2.18" />
    <path strokeLinecap="round" d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5" />
  </svg>
);

const PERIODOS_METRICAS = [
  { id: 'hoje', label: 'Hoje', dias: 0, textoRelatorio: 'Hoje' },
  { id: '7d', label: '7 dias', dias: 7, textoRelatorio: 'Últimos 7 dias' },
  { id: '30d', label: '30 dias', dias: 30, textoRelatorio: 'Últimos 30 dias' },
  { id: 'total', label: 'Total', dias: null, textoRelatorio: 'Todo o período' },
];

const ARENA_DASHBOARD_COLUMNS =
  'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, logo_video_url, patrocinadores, limite_quadras, plano_nome, ativa, criado_em';
const TAMANHO_PAGINA_MODERACAO = 24;

function ConteudoDashboardArena() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const arenaQueryId = searchParams.get('arena');

  const [ehAdmin, setEhAdmin] = useState(false);
  const [modoSuporteNoc, setModoSuporteNoc] = useState(false);
  const [arena, setArena] = useState(null);
  const [minhasArenas, setMinhasArenas] = useState([]);
  const [quadras, setQuadras] = useState([]);
  const [carregando, setCarregando] = useState(true);

  // Cadastro / Edição de quadras
  const [nomeQuadra, setNomeQuadra] = useState('');
  const [fotoUrl, setFotoUrl] = useState('');
  const [criandoQuadra, setCriandoQuadra] = useState(false);

  const [modalEditarAberto, setModalEditarAberto] = useState(false);
  const [quadraParaEditar, setQuadraParaEditar] = useState(null);
  const [editNome, setEditNome] = useState('');
  const [editFotoUrl, setEditFotoUrl] = useState('');
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const [excluindoQuadra, setExcluindoQuadra] = useState(false);

  // Moderação de gravações (últimos 5 dias)
  const [quadraSelecionada, setQuadraSelecionada] = useState(null);
  const [replaysQuadra, setReplaysQuadra] = useState([]);
  const [totalReplaysQuadra, setTotalReplaysQuadra] = useState(0);
  const [carregandoReplays, setCarregandoReplays] = useState(false);
  const [carregandoMaisReplays, setCarregandoMaisReplays] = useState(false);
  const [filtroDiasModeracao, setFiltroDiasModeracao] = useState('5'); // '1' (hoje) ou '5'
  const [excluindoReplayId, setExcluindoReplayId] = useState(null);

  // Logos (oficial e sem fundo para vídeo) e 4 patrocinadores
  const [logoArenaInput, setLogoArenaInput] = useState('');
  const [logoVideoArenaInput, setLogoVideoArenaInput] = useState('');
  const [patrocinadoresInput, setPatrocinadoresInput] = useState([
    { id: 1, nome: '', logo_url: '', ativo: true },
    { id: 2, nome: '', logo_url: '', ativo: true },
    { id: 3, nome: '', logo_url: '', ativo: true },
    { id: 4, nome: '', logo_url: '', ativo: true },
  ]);
  const [salvandoPatrocinadores, setSalvandoPatrocinadores] = useState(false);

  // Métricas por período + ranking por quadra
  const [periodoMetricas, setPeriodoMetricas] = useState('30d');
  const periodoMetricasRef = useRef('30d');
  const usuarioIdRef = useRef(null);
  const arenaAtivaCarregadaRef = useRef(null);
  const [carregandoMetricas, setCarregandoMetricas] = useState(false);
  const [metricasArena, setMetricasArena] = useState({
    lances: 0,
    visualizacoes: 0,
    downloads: 0,
    porQuadra: [],
  });

  // Popup customizado
  const [notificacao, setNotificacao] = useState({
    aberto: false,
    tipo: 'alert',
    titulo: '',
    mensagem: '',
    onConfirmar: null,
  });

  const [urlBaseSistema, setUrlBaseSistema] = useState(
    process.env.NEXT_PUBLIC_APP_URL || 'https://www.foxreplay.com.br'
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined') {
        setUrlBaseSistema(process.env.NEXT_PUBLIC_APP_URL || window.location.origin);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const linkPortalPublico = arena ? `${urlBaseSistema}/arena/${arena.id}` : '';

  const mostrarAviso = (titulo, mensagem) => {
    setNotificacao({ aberto: true, tipo: 'alert', titulo, mensagem, onConfirmar: null });
  };

  const mostrarConfirmacao = (titulo, mensagem, acaoConfirmada) => {
    setNotificacao({ aberto: true, tipo: 'confirm', titulo, mensagem, onConfirmar: acaoConfirmada });
  };

  const fecharNotificacao = () => {
    setNotificacao((prev) => ({ ...prev, aberto: false }));
  };

  // Escape fecha modais abertos
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (notificacao.aberto) {
        fecharNotificacao();
      } else if (modalEditarAberto) {
        setModalEditarAberto(false);
        setQuadraParaEditar(null);
      } else if (quadraSelecionada) {
        setQuadraSelecionada(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notificacao.aberto, modalEditarAberto, quadraSelecionada]);

  // Carrega métricas por período + ranking por quadra
  const carregarMetricas = useCallback(async (arenaId, periodoId) => {
    if (!arenaId) return;
    setCarregandoMetricas(true);
    const cfg = PERIODOS_METRICAS.find((p) => p.id === periodoId) || PERIODOS_METRICAS[2];

    try {
      const { data, error } = await supabase.rpc('obter_metricas_arena_periodo', {
        p_arena_id: arenaId,
        p_dias: cfg.dias,
      });

      if (!error && data) {
        setMetricasArena({
          lances: Number(data.lances || 0),
          visualizacoes: Number(data.visualizacoes || 0),
          downloads: Number(data.downloads || 0),
          porQuadra: Array.isArray(data.por_quadra) ? data.por_quadra : [],
        });
        return;
      }

      // Fallback para RPC V2 caso V3 ainda não tenha sido executada
      const { data: fallback } = await supabase.rpc('obter_metricas_arena', {
        p_arena_id: arenaId,
      });
      if (fallback) {
        setMetricasArena({
          lances: Number(fallback.lances || 0),
          visualizacoes: Number(fallback.visualizacoes || 0),
          downloads: Number(fallback.downloads || 0),
          porQuadra: [],
        });
      }
    } catch (err) {
      console.warn('Falha ao carregar métricas:', err);
    } finally {
      setCarregandoMetricas(false);
    }
  }, []);

  const carregarDados = useCallback(
    async (arenaId, arenaPreCarregada = null) => {
      setCarregando(true);
      try {
        let dadosArena = arenaPreCarregada;
        if (!dadosArena || dadosArena.id !== arenaId) {
          const { data, error: erroArena } = await supabase
            .from('arenas')
            .select(ARENA_DASHBOARD_COLUMNS)
            .eq('id', arenaId)
            .single();

          if (erroArena) throw erroArena;
          dadosArena = data;
        }
        setArena(dadosArena);
        setLogoArenaInput(dadosArena.logo_url || '');
        setLogoVideoArenaInput(dadosArena.logo_video_url || '');

        const patsCarregados =
          Array.isArray(dadosArena.patrocinadores) && dadosArena.patrocinadores.length > 0
            ? dadosArena.patrocinadores
            : [];

        const slotsFormatados = Array.from({ length: 4 }).map((_, idx) => {
          const item = patsCarregados[idx];
          return item
            ? { ...item, id: idx + 1 }
            : { id: idx + 1, nome: '', logo_url: '', ativo: true };
        });
        setPatrocinadoresInput(slotsFormatados);

        // Quadras + status limpo dos totens via RPC (sem expor token nem RTSP)
        const [resQuadras, resStatusTotens] = await Promise.all([
          supabase
            .from('quadras')
            .select('id, nome, status, foto_url')
            .eq('arena_id', arenaId)
            .order('criado_em', { ascending: true }),
          supabase.rpc('listar_status_totens_arena', { p_arena_id: arenaId }),
        ]);

        if (resQuadras.error) throw resQuadras.error;

        const mapaStatus = new Map();
        if (!resStatusTotens.error && Array.isArray(resStatusTotens.data)) {
          resStatusTotens.data.forEach((st) => mapaStatus.set(st.quadra_id, st));
        }

        const quadrasFormatadas = (resQuadras.data || []).map((q) => {
          const st = mapaStatus.get(q.id);
          const ultimoPing = st?.ultimo_heartbeat ? new Date(st.ultimo_heartbeat).getTime() : 0;
          const onlineAgora = ultimoPing > 0 && Date.now() - ultimoPing < 3 * 60 * 1000;

          return {
            id: q.id,
            nome: q.nome,
            status: q.status,
            fotoUrl: q.foto_url,
            temTotem: Boolean(st?.tem_totem),
            onlineAgora,
            cameraOnline: st?.camera_online !== false,
          };
        });

        setQuadras(quadrasFormatadas);
        await carregarMetricas(arenaId, periodoMetricasRef.current);
      } catch (error) {
        console.error('Erro ao carregar dados do dashboard:', error);
      } finally {
        setCarregando(false);
      }
    },
    [carregarMetricas]
  );

  // Auth Guard
  useEffect(() => {
    if (arenaQueryId && arenaAtivaCarregadaRef.current === arenaQueryId) {
      return;
    }

    let cancelado = false;
    async function verificarSessaoSegura() {
      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError || !user) {
          router.replace('/entrar?motivo=gestor&redirect=/dashboard');
          return;
        }

        const superAdmin = isSuperAdmin(user);
        usuarioIdRef.current = user.id;
        if (!cancelado) setEhAdmin(superAdmin);

        let queryArenas = supabase
          .from('arenas')
          .select(ARENA_DASHBOARD_COLUMNS)
          .order('nome', { ascending: true });

        if (!superAdmin) {
          queryArenas = queryArenas.eq('usuario_id', user.id);
        }

        const { data: arenasData, error: erroListaArenas } = await queryArenas;
        if (erroListaArenas) throw erroListaArenas;

        const arenasDisponiveis = arenasData || [];

        if (arenasDisponiveis.length === 0) {
          if (superAdmin) {
            router.replace('/admin');
          } else {
            router.replace('/perfil');
          }
          return;
        }

        if (cancelado) return;
        setMinhasArenas(arenasDisponiveis);

        const idPreferido = arenaQueryId || getArenaAtivaId();
        const arenaEncontrada =
          arenasDisponiveis.find((a) => a.id === idPreferido) || arenasDisponiveis[0];

        const ehSuporte = Boolean(superAdmin && arenaEncontrada.usuario_id !== user.id);
        setModoSuporteNoc(ehSuporte);
        setArenaAtivaId(arenaEncontrada.id);
        arenaAtivaCarregadaRef.current = arenaEncontrada.id;
        carregarDados(arenaEncontrada.id, arenaEncontrada);
      } catch (err) {
        console.error('Erro no Auth Guard:', err);
        router.replace('/entrar');
      }
    }

    verificarSessaoSegura();
    return () => {
      cancelado = true;
    };
  }, [router, arenaQueryId, carregarDados]);

  const handleMudarArenaAtiva = (idNovaArena) => {
    if (!idNovaArena || idNovaArena === arena?.id) return;
    const selecionada = minhasArenas.find((a) => a.id === idNovaArena) || null;
    const ehSuporte = Boolean(
      ehAdmin && selecionada && usuarioIdRef.current && selecionada.usuario_id !== usuarioIdRef.current
    );
    arenaAtivaCarregadaRef.current = idNovaArena;
    setModoSuporteNoc(ehSuporte);
    setArenaAtivaId(idNovaArena);
    setQuadraSelecionada(null);
    setModalEditarAberto(false);
    carregarDados(idNovaArena, selecionada);
    if (arenaQueryId) {
      router.replace(`/dashboard?arena=${encodeURIComponent(idNovaArena)}`, { scroll: false });
    }
  };

  const handleTrocarPeriodo = (novoPeriodo) => {
    periodoMetricasRef.current = novoPeriodo;
    setPeriodoMetricas(novoPeriodo);
    if (arena?.id) {
      carregarMetricas(arena.id, novoPeriodo);
    }
  };

  const handleSalvarPatrocinadores = async (e) => {
    e?.preventDefault();
    if (!arena?.id) return;

    if (!validarUrlHttp(logoArenaInput)) {
      mostrarAviso('URL Inválida', 'A logo oficial da arena precisa ser uma URL válida http:// ou https://.');
      return;
    }

    if (!validarUrlHttp(logoVideoArenaInput)) {
      mostrarAviso('URL Inválida', 'A logo da arena para o vídeo precisa ser uma URL válida http:// ou https://.');
      return;
    }

    const slotInvalido = patrocinadoresInput.findIndex((p) => !validarUrlHttp(p.logo_url));
    if (slotInvalido !== -1) {
      mostrarAviso('URL Inválida', `A logo do Patrocinador 0${slotInvalido + 1} precisa ser válida.`);
      return;
    }

    setSalvandoPatrocinadores(true);
    try {
      const logoLimpa = logoArenaInput.trim() || null;
      const logoVideoLimpa = logoVideoArenaInput.trim() || null;
      const { error: errDb } = await supabase
        .from('arenas')
        .update({
          logo_url: logoLimpa,
          logo_video_url: logoVideoLimpa,
          patrocinadores: patrocinadoresInput,
        })
        .eq('id', arena.id);

      if (errDb) throw errDb;

      fetchComToken('/api/cache/revalidate-arena', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arenaId: arena.id }),
      }).catch(() => {});

      setArena((prev) =>
        prev
          ? { ...prev, logo_url: logoLimpa, logo_video_url: logoVideoLimpa, patrocinadores: patrocinadoresInput }
          : prev
      );
      setMinhasArenas((prev) =>
        prev.map((a) =>
          a.id === arena.id
            ? { ...a, logo_url: logoLimpa, logo_video_url: logoVideoLimpa, patrocinadores: patrocinadoresInput }
            : a
        )
      );

      mostrarAviso(
        'Marcas Atualizadas',
        'As logos da arena e os 4 espaços de patrocinadores já estão ativos.'
      );
    } catch (err) {
      console.error('Erro ao salvar patrocinadores:', err);
      mostrarAviso('Erro ao Salvar', err.message || 'Não foi possível salvar os patrocinadores.');
    } finally {
      setSalvandoPatrocinadores(false);
    }
  };

  const handleAtualizarSlotPatrocinador = (index, campo, valor) => {
    setPatrocinadoresInput((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], [campo]: valor };
      return copia;
    });
  };

  const handleGerarRelatorioPatrocinadoresWhatsApp = () => {
    if (!arena) return;
    const cfg = PERIODOS_METRICAS.find((p) => p.id === periodoMetricas) || PERIODOS_METRICAS[2];
    const patsAtivos = patrocinadoresInput.filter((p) => p.ativo && p.nome).map((p) => p.nome);
    const listaMarcas = patsAtivos.length > 0 ? patsAtivos.join(', ') : 'Marcas Parceiras';

    const rankingTexto =
      metricasArena.porQuadra.length > 0
        ? `\n\n🏟️ *Destaques por Quadra:*\n` +
          metricasArena.porQuadra
            .slice(0, 5)
            .map((q) => `• ${q.nome}: ${q.lances} lances (${q.downloads} downloads)`)
            .join('\n')
        : '';

    const texto = encodeURIComponent(
      `📊 *Relatório de Impacto de Patrocínio - Fox Replay*\n` +
        `🏟️ *Complexo:* ${arena.nome || 'Nossa Arena'}\n` +
        `📅 *Período:* ${cfg.textoRelatorio}\n\n` +
        `🔥 *Métricas Oficiais de Audiência:*\n` +
        `• *Lances Registrados:* ${metricasArena.lances} jogadas\n` +
        `• *Visualizações Totais:* ${metricasArena.visualizacoes} reproduções\n` +
        `• *Downloads 9:16 com Marca:* ${metricasArena.downloads} compartilhamentos` +
        rankingTexto +
        `\n\n🤝 *Patrocinadores em Exibição:* ${listaMarcas}\n\n` +
        `_Dados auditados pela plataforma Fox Replay._`
    );
    window.open(`https://api.whatsapp.com/send?text=${texto}`, '_blank', 'noopener,noreferrer');
  };

  const handleSolicitarExpansao = () => {
    const msg =
      `Olá equipe Fox Replay! Sou gestor da arena *${arena?.nome || 'Minha Arena'}* ` +
      `(cota atual: ${arena?.limite_quadras || 2} quadras). Gostaria de solicitar expansão de quadras ou ativação de uma nova unidade.`;
    window.open(montarUrlWhatsAppSuporte(msg), '_blank', 'noopener,noreferrer');
  };

  // Moderação de gravações (últimos 5 dias ou hoje) com paginação incremental
  const carregarReplaysDaQuadra = async (
    quadra,
    diasStr = filtroDiasModeracao,
    { offset = 0, append = false } = {}
  ) => {
    if (!quadra?.id) return;

    if (!append) {
      setReplaysQuadra([]);
      setTotalReplaysQuadra(0);
      setQuadraSelecionada(quadra);
      setCarregandoReplays(true);
    } else {
      setCarregandoMaisReplays(true);
    }

    try {
      const inicio = new Date();
      if (diasStr === '1') {
        inicio.setHours(0, 0, 0, 0);
      } else {
        inicio.setDate(inicio.getDate() - 4);
        inicio.setHours(0, 0, 0, 0);
      }

      const fimRange = offset + TAMANHO_PAGINA_MODERACAO - 1;

      let { data, error, count } = await supabase
        .from('replays')
        .select('id, quadra_id, video_url, thumbnail_url, visualizacoes, downloads, criado_em', {
          count: 'exact',
        })
        .eq('quadra_id', quadra.id)
        .gte('criado_em', inicio.toISOString())
        .order('criado_em', { ascending: false })
        .range(offset, fimRange);

      if (error && (error.code === '42703' || String(error.message || '').includes('thumbnail_url'))) {
        const fallback = await supabase
          .from('replays')
          .select('id, quadra_id, video_url, visualizacoes, downloads, criado_em', {
            count: 'exact',
          })
          .eq('quadra_id', quadra.id)
          .gte('criado_em', inicio.toISOString())
          .order('criado_em', { ascending: false })
          .range(offset, fimRange);
        data = fallback.data;
        error = fallback.error;
        count = fallback.count;
      }

      if (error) throw error;
      const novos = Array.isArray(data) ? data : [];

      if (append) {
        setReplaysQuadra((prev) => {
          const idsExistentes = new Set(prev.map((r) => r.id));
          const filtrados = novos.filter((r) => !idsExistentes.has(r.id));
          return [...prev, ...filtrados];
        });
      } else {
        setReplaysQuadra(novos);
      }

      if (typeof count === 'number') {
        setTotalReplaysQuadra(count);
      } else if (!append) {
        setTotalReplaysQuadra(novos.length);
      }
    } catch (err) {
      console.error('Erro ao buscar replays da quadra:', err);
    } finally {
      if (append) {
        setCarregandoMaisReplays(false);
      } else {
        setCarregandoReplays(false);
      }
    }
  };

  const handleCarregarMaisReplays = () => {
    if (!quadraSelecionada || carregandoMaisReplays || replaysQuadra.length >= totalReplaysQuadra) {
      return;
    }
    carregarReplaysDaQuadra(quadraSelecionada, filtroDiasModeracao, {
      offset: replaysQuadra.length,
      append: true,
    });
  };

  const handleExcluirReplay = (replay) => {
    mostrarConfirmacao(
      'Excluir Replay Permanentemente?',
      'Este vídeo será apagado da nuvem e não poderá mais ser acessado pelos atletas (ideal para solicitações de privacidade/LGPD).',
      async () => {
        setExcluindoReplayId(replay.id);
        try {
          await fetchComToken(`/api/replays/${replay.id}`, {
            method: 'DELETE',
          });

          setReplaysQuadra((prev) => prev.filter((r) => r.id !== replay.id));
          setTotalReplaysQuadra((prev) => Math.max(0, prev - 1));
          if (arena?.id) carregarMetricas(arena.id, periodoMetricas);
          mostrarAviso('Replay Excluído', 'O vídeo foi removido permanentemente do sistema e do armazenamento.');
        } catch (err) {
          mostrarAviso('Erro na Exclusão', err.message || 'Não foi possível excluir o replay.');
        } finally {
          setExcluindoReplayId(null);
        }
      }
    );
  };

  const handleCriarQuadra = async (e) => {
    e.preventDefault();
    if (!nomeQuadra.trim() || !arena) return;

    const limiteQuadras = arena.limite_quadras || 2;
    if (!ehAdmin && quadras.length >= limiteQuadras) {
      mostrarAviso(
        'Cota de Quadras Atingida',
        `Sua arena possui cota de ${limiteQuadras} quadras no plano contratado. Solicite expansão à equipe Fox Replay.`
      );
      return;
    }

    if (!validarUrlHttp(fotoUrl)) {
      mostrarAviso('URL Inválida', 'A foto da quadra precisa ser uma URL válida.');
      return;
    }

    setCriandoQuadra(true);
    try {
      const { error: erroQuadra } = await supabase.from('quadras').insert([
        {
          arena_id: arena.id,
          nome: nomeQuadra.trim(),
          foto_url: fotoUrl.trim() || null,
        },
      ]);

      if (erroQuadra) throw erroQuadra;

      fetchComToken('/api/cache/revalidate-arena', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arenaId: arena.id }),
      }).catch(() => {});

      setNomeQuadra('');
      setFotoUrl('');
      mostrarAviso(
        'Quadra Cadastrada',
        'Nova quadra criada com sucesso! Nossa equipe técnica vinculará o totem físico no momento da instalação.'
      );
      carregarDados(arena.id, arena);
    } catch (error) {
      mostrarAviso('Erro no Cadastro', error.message || 'Não foi possível cadastrar a quadra.');
    } finally {
      setCriandoQuadra(false);
    }
  };

  const abrirModalEditar = (quadra) => {
    setQuadraParaEditar(quadra);
    setEditNome(quadra.nome);
    setEditFotoUrl(quadra.fotoUrl || '');
    setModalEditarAberto(true);
  };

  const handleSalvarEdicao = async (e) => {
    e.preventDefault();
    if (!editNome.trim() || !quadraParaEditar || !arena) return;

    if (!validarUrlHttp(editFotoUrl)) {
      mostrarAviso('URL Inválida', 'A foto de capa precisa ser uma URL válida.');
      return;
    }

    setSalvandoEdicao(true);
    try {
      const { error } = await supabase
        .from('quadras')
        .update({
          nome: editNome.trim(),
          foto_url: editFotoUrl.trim() || null,
        })
        .eq('id', quadraParaEditar.id);

      if (error) throw error;

      fetchComToken('/api/cache/revalidate-arena', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arenaId: arena.id }),
      }).catch(() => {});

      mostrarAviso('Atualizado', 'As alterações da quadra foram salvas com sucesso.');
      setModalEditarAberto(false);
      carregarDados(arena.id, arena);
    } catch (error) {
      mostrarAviso('Erro', error.message || 'Não foi possível salvar as alterações.');
    } finally {
      setSalvandoEdicao(false);
    }
  };

  const handleExcluirQuadra = (idQuadra) => {
    mostrarConfirmacao(
      'Excluir Quadra?',
      'Tem certeza que deseja excluir esta quadra? Todos os replays associados a ela serão perdidos.',
      async () => {
        setExcluindoQuadra(true);
        try {
          const { error } = await supabase.from('quadras').delete().eq('id', idQuadra);
          if (error) throw error;

          fetchComToken('/api/cache/revalidate-arena', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ arenaId: arena.id }),
          }).catch(() => {});

          mostrarAviso('Removida', 'A quadra foi excluída com sucesso.');
          setModalEditarAberto(false);
          carregarDados(arena.id, arena);
        } catch {
          mostrarAviso('Erro', 'Não foi possível excluir a quadra.');
        } finally {
          setExcluindoQuadra(false);
        }
      }
    );
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    clearArenaAtivaId();
    router.push('/entrar');
  };

  const limiteQuadras = arena?.limite_quadras || 2;
  const cotaAtingida = !ehAdmin && quadras.length >= limiteQuadras;
  const arenaPausada = arena?.ativa === false;

  return (
    <>
      <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans relative selection:bg-[#F8A902] selection:text-[#0B0C0E] overflow-x-hidden print:hidden safe-pb">
        <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />
        <div className="absolute top-0 right-1/4 w-[500px] h-[350px] bg-[#F8A902]/10 rounded-full blur-[140px] pointer-events-none" />

        {/* CABEÇALHO GLOBAL CONTEXTUAL */}
        <AppHeader
          theme="dark"
          activeRoute="dashboard"
          badge="Gestor"
          showLogout={true}
          onLogout={handleLogout}
        />

        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 py-8 relative z-10 space-y-7">
          {/* BANNER DE MODO SUPORTE NOC (QUANDO SUPER ADMIN ABRE ARENA DE OUTRO GESTOR VIA /admin) */}
          {modoSuporteNoc && arena && (
            <div className="p-4 rounded-2xl bg-[#18191C] border border-[#F8A902]/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-[10px] font-mono font-black uppercase tracking-widest text-[#F8A902] block">
                  Modo Suporte NOC &bull; Super Admin
                </span>
                <p className="text-xs text-[#C4CCD8] font-medium">
                  Visualizando a arena <strong className="font-black uppercase text-[#ECF0F5]">{arena.nome}</strong>
                  {arena.email_contato ? ` (${arena.email_contato})` : ''}.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href="/admin"
                  className="px-3.5 py-2 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs transition-colors"
                >
                  Voltar ao NOC Admin
                </Link>
              </div>
            </div>
          )}

          {/* BARRA DE UNIDADE ATIVA & EXPANSÃO */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#18191C] border border-[#2D3139] px-5 py-4 rounded-2xl shadow-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#F8A902] bg-[#F8A902]/12 border border-[#F8A902]/30 px-2.5 py-0.5 rounded-full">
                  {arena?.plano_nome || 'Plano Padrão'}
                </span>
                <span className="text-[11px] font-mono text-[#9FA8B6]">
                  Cota: {quadras.length}/{limiteQuadras} quadras
                </span>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap pt-0.5">
                <span className="text-[#8A93A2] text-[10px] font-bold uppercase tracking-wider">
                  {ehAdmin ? 'Arena:' : 'Unidade:'}
                </span>
                {minhasArenas.length > 1 ? (
                  <CustomSelect
                    theme="dark"
                    value={arena?.id || ''}
                    onChange={(val) => handleMudarArenaAtiva(val)}
                    ariaLabel="Selecionar arena"
                    className="w-full sm:w-72"
                    buttonClassName="py-1.5 min-h-[34px] font-black"
                    options={minhasArenas.map((a) => ({
                      value: a.id,
                      label: `${a.nome}${a.cidade ? ` (${a.cidade})` : ''}${a.ativa === false ? ' — PAUSADA' : ''}`,
                    }))}
                  />
                ) : (
                  <span className="text-sm font-black text-[#ECF0F5]">
                    {arena?.nome}
                    {arena?.cidade ? ` (${arena.cidade})` : ''}
                    {arena?.ativa === false ? ' — PAUSADA' : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/perfil?acao=senha"
                className="text-xs font-bold text-[#ECF0F5] bg-[#22242A] hover:bg-[#2D3139] border border-[#2D3139] px-3.5 py-2 rounded-xl transition-all"
              >
                Alterar Senha
              </Link>
              <button
                type="button"
                onClick={handleSolicitarExpansao}
                className="text-xs font-bold text-[#FBBF24] bg-[#F8A902]/12 hover:bg-[#F8A902]/20 border border-[#F8A902]/30 px-4 py-2 rounded-xl transition-all cursor-pointer"
              >
                Solicitar Expansão / Nova Unidade ↗
              </button>
            </div>
          </div>

          {/* ALERTA DE ARENA PAUSADA (PAUSA SUAVE) */}
          {arenaPausada && (
            <div className="p-4 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/35 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#F87171]">
                  Arena Temporariamente Pausada
                </h3>
                <p className="text-xs text-[#C4CCD8] leading-relaxed">
                  Novos replays dos totens estão suspensos e a arena está oculta na busca pública. Lances já favoritados pelos atletas continuam disponíveis.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSolicitarExpansao}
                className="px-4 py-2 rounded-xl bg-[#EF4444] hover:bg-[#EF4444]/90 text-white font-bold text-xs uppercase tracking-wider shrink-0 cursor-pointer"
              >
                Falar com Suporte
              </button>
            </div>
          )}

          {/* BENTO 1: PLACA QR CODE E PORTAL PÚBLICO */}
          <div className="glass-card-dark rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
            <div className="space-y-3 text-center md:text-left max-w-xl">
              <span className="text-[10px] font-black text-[#F8A902] bg-[#F8A902]/12 border border-[#F8A902]/25 px-3 py-1 rounded-full uppercase tracking-widest inline-block">
                Merchandising Físico da Arena
              </span>
              <h2 className="text-xl font-black text-[#ECF0F5] uppercase tracking-tight">
                Portal de Replays Operacional
              </h2>
              <p className="text-[#9FA8B6] text-xs leading-relaxed font-medium">
                Imprima a placa oficial para fixar na recepção ou nas quadras. Os atletas apontam a câmera do celular e baixam os lances com a marca da sua arena e dos patrocinadores.
              </p>
              <div className="pt-1 flex flex-wrap gap-3 justify-center md:justify-start">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="text-xs bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black px-5 py-2.5 rounded-xl transition-all uppercase tracking-wider shadow-sm active:scale-95 cursor-pointer"
                >
                  Imprimir Placa QR ({arena?.nome})
                </button>
                <a
                  href={linkPortalPublico}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs bg-[#22242A] hover:bg-[#2D3139] text-[#ECF0F5] border border-[#2D3139] px-4 py-2.5 rounded-xl transition-all font-bold tracking-wide shadow-sm"
                >
                  Abrir Feed Público ➔
                </a>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-[#2D3139] text-center flex flex-col items-center shrink-0 shadow-inner">
              {linkPortalPublico ? (
                <QRCodeSVG value={linkPortalPublico} size={118} level="H" />
              ) : (
                <div className="w-[118px] h-[118px] bg-zinc-200 animate-pulse rounded-xl" />
              )}
              <span className="text-[9px] text-[#0B0C0E] font-bold uppercase tracking-widest mt-3">
                QR Code da Arena
              </span>
            </div>
          </div>

          {/* BENTO 2: MÉTRICAS POR PERÍODO + RANKING DE QUADRAS + RELATÓRIO WHATSAPP */}
          <ArenaMetricsCard
            periodos={PERIODOS_METRICAS}
            periodoMetricas={periodoMetricas}
            onTrocarPeriodo={handleTrocarPeriodo}
            onGerarRelatorioWhatsApp={handleGerarRelatorioPatrocinadoresWhatsApp}
            carregandoMetricas={carregandoMetricas}
            metricasArena={metricasArena}
          />

          {/* BENTO 3: PATROCINADORES & LOGO COM UPLOAD DIRETO */}
          <ArenaSponsorsCard
            arena={arena}
            logoArenaInput={logoArenaInput}
            setLogoArenaInput={setLogoArenaInput}
            logoVideoArenaInput={logoVideoArenaInput}
            setLogoVideoArenaInput={setLogoVideoArenaInput}
            patrocinadoresInput={patrocinadoresInput}
            onAtualizarSlot={handleAtualizarSlotPatrocinador}
            onSalvar={handleSalvarPatrocinadores}
            salvando={salvandoPatrocinadores}
          />

          {/* BENTO 4: QUADRAS & MODERAÇÃO DE GRAVAÇÕES (SEM TOKEN / SEM RTSP) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
            <div className="glass-card-dark p-6 rounded-2xl shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-[#ECF0F5] uppercase tracking-wider">
                  Adicionar Quadra
                </h2>
                <span className="text-[10px] font-mono font-bold bg-[#F8A902]/12 text-[#F8A902] border border-[#F8A902]/25 px-2 py-0.5 rounded-md">
                  {quadras.length}/{limiteQuadras}
                </span>
              </div>

              {cotaAtingida ? (
                <div className="p-4 bg-[#F8A902]/10 border border-[#F8A902]/30 rounded-xl space-y-2.5">
                  <p className="text-xs font-bold text-[#FBBF24] uppercase">Cota Máxima Atingida</p>
                  <p className="text-[11px] text-[#C4CCD8] leading-normal">
                    Todas as {limiteQuadras} quadras do seu plano já foram cadastradas.
                  </p>
                  <button
                    type="button"
                    onClick={handleSolicitarExpansao}
                    className="w-full py-2 bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black text-[11px] uppercase rounded-lg transition-all cursor-pointer"
                  >
                    Contratar Mais Quadras ↗
                  </button>
                </div>
              ) : (
                <form onSubmit={handleCriarQuadra} className="space-y-4">
                  <div>
                    <label className="block text-[10px] font-bold text-[#8A93A2] mb-1.5 uppercase tracking-widest">
                      Nome da Quadra
                    </label>
                    <input
                      type="text"
                      required
                      value={nomeQuadra}
                      onChange={(e) => setNomeQuadra(e.target.value)}
                      placeholder="Ex: Quadra 1 (Central)"
                      className="w-full px-4 py-3 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder-[#8A93A2] text-xs font-bold focus:outline-none focus:border-[#F8A902] shadow-xs"
                    />
                  </div>

                  <ImageUploadField
                    arenaId={arena?.id}
                    prefixo="quadra"
                    value={fotoUrl}
                    onChange={setFotoUrl}
                    label="Foto da Quadra (Opcional)"
                    compact={true}
                  />

                  <button
                    type="submit"
                    disabled={criandoQuadra}
                    className="w-full py-3 text-[#0B0C0E] font-black text-xs uppercase tracking-widest rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] transition-all disabled:opacity-50 shadow-sm cursor-pointer"
                  >
                    {criandoQuadra ? 'Salvando...' : 'Cadastrar Quadra'}
                  </button>
                </form>
              )}

              <div className="pt-4 border-t border-[#2D3139] text-[11px] text-[#9FA8B6] leading-relaxed">
                <strong className="text-[#ECF0F5] block mb-0.5">Instalação & Suporte Técnico</strong>
                A vinculação física dos totens e câmeras é feita pela equipe Fox Replay. Precisa de manutenção?{' '}
                <button
                  type="button"
                  onClick={handleSolicitarExpansao}
                  className="text-[#F8A902] font-bold underline cursor-pointer"
                >
                  Chamar suporte
                </button>
                .
              </div>
            </div>

            <div className="md:col-span-2 space-y-4">
              <div className="flex items-center justify-between select-none">
                <h2 className="text-sm font-black text-[#C4CCD8] uppercase tracking-wider">
                  Suas Quadras ({quadras.length})
                </h2>
                <span className="text-xs font-mono text-[#8A93A2]">
                  Cota: {quadras.length} de {limiteQuadras}
                </span>
              </div>

              {carregando ? (
                <div className="flex flex-col items-center justify-center py-12 bg-[#18191C] rounded-2xl border border-[#2D3139]">
                  <div className="w-5 h-5 border-2 border-[#F8A902] border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs text-[#9FA8B6] font-bold mt-3 animate-pulse">
                    Sincronizando dados da arena...
                  </p>
                </div>
              ) : quadras.length === 0 ? (
                <div className="bg-[#18191C] border border-dashed border-[#2D3139] rounded-2xl p-12 text-center text-[#9FA8B6] text-xs font-bold uppercase space-y-2">
                  <p>Nenhuma quadra cadastrada ainda.</p>
                  <p className="text-[11px] text-[#8A93A2] font-normal">
                    Cadastre o nome da sua primeira quadra no formulário ao lado.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {quadras.map((quadra) => (
                    <div
                      key={quadra.id}
                      className="glass-card-dark rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap shadow-xs"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        {quadra.fotoUrl && validarUrlHttp(quadra.fotoUrl) ? (
                          <Image
                            src={quadra.fotoUrl}
                            alt={quadra.nome}
                            width={48}
                            height={48}
                            unoptimized={!isOptimizableImageUrl(quadra.fotoUrl)}
                            className="w-12 h-12 object-cover rounded-xl border border-[#2D3139] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 bg-[#22242A] border border-[#2D3139] rounded-xl flex items-center justify-center shrink-0 text-[#9FA8B6]">
                            <IconBuilding className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-[#ECF0F5] uppercase truncate">
                            {quadra.nome}
                          </h3>
                          <div className="flex items-center gap-2 mt-1">
                            {quadra.temTotem ? (
                              <span className="px-2 py-0.5 text-[9px] font-black bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#22C55E] rounded-full uppercase tracking-wider inline-flex items-center gap-1.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    quadra.onlineAgora ? 'bg-[#22C55E] animate-pulse' : 'bg-[#22C55E]'
                                  }`}
                                />
                                <span>{quadra.onlineAgora ? 'Totem Online' : 'Totem Ativo'}</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[9px] font-black bg-[#F8A902]/12 border border-[#F8A902]/30 text-[#F8A902] rounded-full uppercase tracking-wider inline-flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#F8A902] animate-pulse" />
                                <span>Aguardando Instalação Técnica</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                        <button
                          type="button"
                          onClick={() => carregarReplaysDaQuadra(quadra, filtroDiasModeracao)}
                          className="text-xs bg-[#22242A] border border-[#2D3139] text-[#ECF0F5] px-3.5 py-2 rounded-xl hover:border-[#F8A902]/50 hover:text-[#FBBF24] transition-all font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <IconFilm className="w-3.5 h-3.5" />
                          <span>Gravações</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirModalEditar(quadra)}
                          aria-label={`Editar ${quadra.nome}`}
                          className="text-xs bg-[#22242A] border border-[#2D3139] text-[#9FA8B6] px-3 py-2 rounded-xl hover:border-[#8A93A2] hover:text-[#ECF0F5] transition-all cursor-pointer"
                        >
                          <IconSettings className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* MODAL DE MODERAÇÃO DE GRAVAÇÕES (ÚLTIMOS 5 DIAS + EXCLUSÃO REAL) */}
        <ModerationModal
          quadraSelecionada={quadraSelecionada}
          onClose={() => setQuadraSelecionada(null)}
          filtroDiasModeracao={filtroDiasModeracao}
          onMudarFiltroDias={(dias) => {
            setFiltroDiasModeracao(dias);
            carregarReplaysDaQuadra(quadraSelecionada, dias);
          }}
          carregandoReplays={carregandoReplays}
          carregandoMaisReplays={carregandoMaisReplays}
          replaysQuadra={replaysQuadra}
          totalReplaysQuadra={totalReplaysQuadra}
          onCarregarMaisReplays={handleCarregarMaisReplays}
          urlBaseSistema={urlBaseSistema}
          excluindoReplayId={excluindoReplayId}
          onExcluirReplay={handleExcluirReplay}
        />

        {/* MODAL EDITAR QUADRA */}
        {modalEditarAberto && quadraParaEditar && (
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-fadeIn"
            onClick={() => {
              setModalEditarAberto(false);
              setQuadraParaEditar(null);
            }}
          >
            <div
              className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-[#2D3139] pb-4 mb-5">
                <h3 className="text-sm font-black uppercase tracking-wider text-[#ECF0F5]">
                  Ajustes: <span className="text-[#F8A902]">{quadraParaEditar.nome}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setModalEditarAberto(false);
                    setQuadraParaEditar(null);
                  }}
                  aria-label="Fechar modal"
                  className="text-[#9FA8B6] hover:text-[#ECF0F5] w-9 h-9 rounded-xl bg-[#22242A] border border-[#2D3139] flex items-center justify-center text-xs cursor-pointer active:scale-95"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSalvarEdicao} className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-[#8A93A2] mb-1.5 uppercase tracking-widest">
                    Nome da Quadra
                  </label>
                  <input
                    type="text"
                    required
                    value={editNome}
                    onChange={(e) => setEditNome(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] text-xs font-bold focus:outline-none focus:border-[#F8A902]"
                  />
                </div>

                <ImageUploadField
                  arenaId={arena?.id}
                  prefixo={`quadra-${quadraParaEditar.id.slice(0, 8)}`}
                  value={editFotoUrl}
                  onChange={setEditFotoUrl}
                  label="Foto de Capa (Opcional)"
                  compact={true}
                />

                <div className="pt-2 flex flex-col gap-2.5">
                  <button
                    type="submit"
                    disabled={salvandoEdicao}
                    className="w-full py-3.5 text-[#0B0C0E] font-black text-xs uppercase tracking-widest rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] transition-all disabled:opacity-50 cursor-pointer min-h-[44px] active:scale-95"
                  >
                    {salvandoEdicao ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                  <button
                    type="button"
                    disabled={excluindoQuadra}
                    onClick={() => handleExcluirQuadra(quadraParaEditar.id)}
                    className="w-full py-3 bg-[#EF4444]/10 hover:bg-[#EF4444]/20 border border-[#EF4444]/30 text-[#F87171] font-bold text-xs uppercase tracking-widest rounded-xl transition-all cursor-pointer min-h-[44px] active:scale-95 disabled:opacity-50"
                  >
                    {excluindoQuadra ? 'Excluindo...' : 'Excluir Quadra'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* POPUP DE NOTIFICAÇÃO CUSTOMIZADO */}
        {notificacao.aberto && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[100] flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-6 w-full max-w-sm text-center shadow-2xl space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-black uppercase tracking-widest text-[#F8A902] bg-[#F8A902]/12 border border-[#F8A902]/25 px-3 py-1.5 rounded-xl inline-block">
                  {notificacao.titulo}
                </h3>
                <p className="text-sm font-semibold text-[#ECF0F5] leading-relaxed pt-2">
                  {notificacao.mensagem}
                </p>
              </div>

              <div className="pt-1 flex items-center justify-center gap-3">
                {notificacao.tipo === 'confirm' ? (
                  <>
                    <button
                      type="button"
                      onClick={fecharNotificacao}
                      className="flex-1 py-3 bg-[#22242A] border border-[#2D3139] text-[#C4CCD8] font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const fn = notificacao.onConfirmar;
                        fecharNotificacao();
                        if (fn) fn();
                      }}
                      className="flex-1 py-3 bg-[#EF4444] hover:bg-[#EF4444]/90 text-white font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer"
                    >
                      Confirmar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={fecharNotificacao}
                    className="w-full py-3 bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black text-xs uppercase tracking-widest rounded-xl cursor-pointer"
                  >
                    Entendido
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* FLYER IMPRESSÃO DIRECT-TO-PAPER (A4) */}
      <QrPrintFlyer arenaNome={arena?.nome} linkPortalPublico={linkPortalPublico} />
    </>
  );
}

export default function DashboardArena() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0C0E] flex items-center justify-center text-xs text-[#9FA8B6]">
          Carregando painel da arena...
        </div>
      }
    >
      <ConteudoDashboardArena />
    </Suspense>
  );
}
