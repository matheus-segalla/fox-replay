'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import { isOptimizableImageUrl } from '@/lib/validators';
import { IconMapPin, IconRefresh, IconShare } from '@/components/icons';
import BrandLogo from '@/components/BrandLogo';
import ArenaReplaysGrid from './components/ArenaReplaysGrid';

const TAMANHO_PAGINA = 12;

function dataDentroDaJanela5Dias(ymd, hojeStr) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
    const [a, m, d] = ymd.split('-').map(Number);
    const alvo = new Date(a, m - 1, d);
    const [ah, mh, dh] = hojeStr.split('-').map(Number);
    const hoje = new Date(ah, mh - 1, dh);
    const diffDias = Math.round((hoje.getTime() - alvo.getTime()) / (24 * 60 * 60 * 1000));
    return diffDias >= 0 && diffDias < 5;
}

function IconCalendar({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
            <line x1="16" x2="16" y1="2" y2="6" />
            <line x1="8" x2="8" y1="2" y2="6" />
            <line x1="3" x2="21" y1="10" y2="10" />
        </svg>
    );
}

function IconClock({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
        </svg>
    );
}

function IconArrowLeft({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 18-6-6 6-6" />
        </svg>
    );
}

function IconCheck({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
        </svg>
    );
}

function ConteudoPortalArena({
    initialArena = null,
    initialQuadras = [],
    initialReplays = [],
    initialTotalReplays = 0,
    initialDateStr = null,
}) {
    const params = useParams();
    const searchParams = useSearchParams();
    const arenaId = params.arenaId;
    const router = useRouter();

    const temDadosSsr = Boolean(initialArena && initialArena.id === arenaId);

    // Dados da Arena e Quadras (hidratados pelo Server Component quando disponíveis)
    const [arena, setArena] = useState(temDadosSsr ? initialArena : null);
    const [quadras, setQuadras] = useState(temDadosSsr ? initialQuadras : []);
    const [replays, setReplays] = useState(temDadosSsr ? initialReplays : []);
    const [totalReplays, setTotalReplays] = useState(temDadosSsr ? initialTotalReplays : 0);
    const [carregando, setCarregando] = useState(!temDadosSsr);
    const [carregandoReplays, setCarregandoReplays] = useState(false);
    const [erroArena, setErroArena] = useState(false);
    const feedTopRef = useRef(null);
    const toastTimerRef = useRef(null);
    const copyTimerRef = useRef(null);
    const pulouPrimeiroFetchReplaysRef = useRef(false);
    const [linkArenaCopiado, setLinkArenaCopiado] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);

    const lerFiltrosSalvos = () => {
        if (typeof window === 'undefined' || !arenaId) return {};
        try {
            // Só restaura filtros de sessionStorage quando estiver voltando da página /jogada
            const voltandoDeJogada = sessionStorage.getItem('fox_voltando_jogada') === '1';
            if (!voltandoDeJogada) return {};
            const raw = sessionStorage.getItem(`fox_filtros_arena_${arenaId}`);
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    };

    // Estados de Filtro (URL tem prioridade; sessionStorage só vale ao voltar de /jogada)
    const [quadraAtiva, setQuadraAtiva] = useState(() => {
        const urlQ = searchParams.get('quadra');
        if (urlQ) return urlQ;
        return lerFiltrosSalvos().quadra || 'todas';
    });

    const [paginaAtual, setPaginaAtual] = useState(() => {
        const urlPag = parseInt(searchParams.get('pagina') || '', 10);
        if (!Number.isNaN(urlPag) && urlPag >= 1) return urlPag;
        const salvoPag = parseInt(lerFiltrosSalvos().pagina || '', 10);
        return !Number.isNaN(salvoPag) && salvoPag >= 1 ? salvoPag : 1;
    });

    // Helper para identificar a quadra selecionada
    const quadraSelecionadaObj = useMemo(() => {
        if (quadraAtiva === 'todas') return null;
        return quadras.find(q => q.id === quadraAtiva) || null;
    }, [quadras, quadraAtiva]);

    // Monograma da Arena como fallback de identidade visual
    const iniciaisArena = useMemo(() => {
        if (!arena?.nome) return 'FR';
        const partes = arena.nome.trim().split(/\s+/);
        if (partes.length === 1) return partes[0].substring(0, 2).toUpperCase();
        return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
    }, [arena]);

    const bannerArena = arena?.foto_url && arena.foto_url !== arena?.logo_url ? arena.foto_url : null;
    const logoArena = arena?.logo_url || null;
    const quadrasAtivasCount = useMemo(
        () => quadras.filter((q) => !q.status || q.status === 'ativa').length,
        [quadras]
    );
    
    // Data padrão: hoje em YYYY-MM-DD local
    const hojeStr = useMemo(() => {
        const d = new Date();
        const ano = d.getFullYear();
        const mes = String(d.getMonth() + 1).padStart(2, '0');
        const dia = String(d.getDate()).padStart(2, '0');
        return `${ano}-${mes}-${dia}`;
    }, []);

    const ontemStr = useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        const ano = d.getFullYear();
        const mes = String(d.getMonth() + 1).padStart(2, '0');
        const dia = String(d.getDate()).padStart(2, '0');
        return `${ano}-${mes}-${dia}`;
    }, []);

    const [dataFiltro, setDataFiltro] = useState(() => {
        const urlData = searchParams.get('data');
        if (urlData === 'todas' || dataDentroDaJanela5Dias(urlData, hojeStr)) return urlData;
        const salvoData = lerFiltrosSalvos().data;
        if (salvoData === 'todas' || dataDentroDaJanela5Dias(salvoData, hojeStr)) return salvoData;
        return hojeStr;
    });
    const [periodoFiltro, setPeriodoFiltro] = useState(() => {
        const urlHora = searchParams.get('hora');
        if (urlHora) return urlHora;
        return lerFiltrosSalvos().hora || 'todos';
    }); // 'todos' ou hora exata '6', '7', ... '23'

    // Consome flag de retorno de /jogada após inicializar os filtros
    useEffect(() => {
        try {
            sessionStorage.removeItem('fox_voltando_jogada');
        } catch {}
    }, []);

    // Sincroniza filtros na URL e em sessionStorage para preservar estado ao voltar de /jogada
    useEffect(() => {
        if (!arenaId || typeof window === 'undefined') return;
        try {
            sessionStorage.setItem(
                `fox_filtros_arena_${arenaId}`,
                JSON.stringify({
                    quadra: quadraAtiva,
                    data: dataFiltro,
                    hora: periodoFiltro,
                    pagina: paginaAtual,
                })
            );
        } catch {}

        const paramsUrl = new URLSearchParams();
        if (quadraAtiva && quadraAtiva !== 'todas') paramsUrl.set('quadra', quadraAtiva);
        if (dataFiltro && dataFiltro !== hojeStr) paramsUrl.set('data', dataFiltro);
        if (periodoFiltro && periodoFiltro !== 'todos') paramsUrl.set('hora', periodoFiltro);
        if (paginaAtual > 1) paramsUrl.set('pagina', String(paginaAtual));

        const qs = paramsUrl.toString();
        const novaUrl = qs ? `/arena/${arenaId}?${qs}` : `/arena/${arenaId}`;
        if (`${window.location.pathname}${window.location.search}` !== novaUrl) {
            window.history.replaceState(null, '', novaUrl);
        }
    }, [arenaId, quadraAtiva, dataFiltro, periodoFiltro, paginaAtual, hojeStr]);
    const [toastMensagem, setToastMensagem] = useState(null);
    const [calendarioAberto, setCalendarioAberto] = useState(false);
    const [menuHoraAberto, setMenuHoraAberto] = useState(false);
    const [menuQuadraAberto, setMenuQuadraAberto] = useState(false);

    // Faixas horárias de 1 hora (06:00 às 23:00)
    const faixasHorario = useMemo(() => {
        return Array.from({ length: 18 }, (_, i) => {
            const h = i + 6;
            return {
                id: String(h),
                label: `${String(h).padStart(2, '0')}:00 - ${String(h + 1).padStart(2, '0')}:00`,
                curto: `${String(h).padStart(2, '0')}h - ${String(h + 1).padStart(2, '0')}h`,
            };
        });
    }, []);

    const rotuloHoraSelecionada = useMemo(() => {
        if (periodoFiltro === 'todos') return 'Horário ▾';
        const encontrada = faixasHorario.find((f) => f.id === periodoFiltro);
        return encontrada ? `${encontrada.curto} ▾` : 'Horário ▾';
    }, [periodoFiltro, faixasHorario]);

    const horarioSelecionadoLabel = useMemo(() => {
        if (periodoFiltro === 'todos') return null;
        const encontrada = faixasHorario.find((f) => f.id === periodoFiltro);
        return encontrada ? encontrada.label : null;
    }, [periodoFiltro, faixasHorario]);

    // Janela de retenção de 5 dias (hoje + 4 dias anteriores)
    const diasDisponiveis = useMemo(() => {
        const diasSemana = [
            'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
            'Quinta-feira', 'Sexta-feira', 'Sábado',
        ];
        const lista = [];
        for (let i = 0; i < 5; i++) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const ano = d.getFullYear();
            const mes = String(d.getMonth() + 1).padStart(2, '0');
            const dia = String(d.getDate()).padStart(2, '0');
            const ymd = `${ano}-${mes}-${dia}`;
            let rotulo = diasSemana[d.getDay()];
            if (i === 0) rotulo = 'Hoje';
            else if (i === 1) rotulo = 'Ontem';
            lista.push({
                dataStr: ymd,
                rotulo,
                dataCurta: `${dia}/${mes}`,
                ehHoje: i === 0,
            });
        }
        return lista;
    }, []);

    const formatarDataAmigavel = (dataYmd) => {
        if (!dataYmd) return '';
        if (dataYmd === 'todas') return 'Todas as datas';
        if (dataYmd === hojeStr) return 'Hoje';
        if (dataYmd === ontemStr) return 'Ontem';
        const partes = dataYmd.split('-');
        if (partes.length === 3) {
            return `${partes[2]}/${partes[1]}`;
        }
        return dataYmd;
    };

    const exibirToast = (msg) => {
        if (toastTimerRef.current) {
            clearTimeout(toastTimerRef.current);
        }
        setToastMensagem(msg);
        toastTimerRef.current = setTimeout(() => {
            setToastMensagem(null);
            toastTimerRef.current = null;
        }, 3000);
    };

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) {
                clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
            }
            if (copyTimerRef.current) {
                clearTimeout(copyTimerRef.current);
                copyTimerRef.current = null;
            }
        };
    }, []);

    // 1. Carrega dados básicos da Arena e suas Quadras (ou apenas persiste última arena se já veio via SSR)
    useEffect(() => {
        if (temDadosSsr && initialArena) {
            try {
                localStorage.setItem('fox_ultima_arena', JSON.stringify({
                    id: initialArena.id,
                    nome: initialArena.nome,
                    cidade: initialArena.cidade,
                    estado: initialArena.estado
                }));
            } catch (e) {}
            return;
        }

        async function carregarArenaEQuadras() {
            try {
                const [resArena, resQuadras] = await Promise.all([
                    supabase
                        .from('public_arenas')
                        .select('id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores')
                        .eq('id', arenaId)
                        .single(),
                    supabase
                        .from('quadras')
                        .select('id, nome, status, foto_url')
                        .eq('arena_id', arenaId)
                        .order('nome', { ascending: true }),
                ]);

                if (resArena.error) throw resArena.error;
                if (resQuadras.error) throw resQuadras.error;

                const dadosArena = resArena.data;
                setArena(dadosArena);
                setQuadras(resQuadras.data || []);

                // Salva no localStorage como última arena visitada
                try {
                    localStorage.setItem('fox_ultima_arena', JSON.stringify({
                        id: dadosArena.id,
                        nome: dadosArena.nome,
                        cidade: dadosArena.cidade,
                        estado: dadosArena.estado
                    }));
                } catch (e) {}

            } catch (error) {
                console.error('Erro ao carregar arena:', error);
                setErroArena(true);
            } finally {
                setCarregando(false);
            }
        }

        if (arenaId) carregarArenaEQuadras();
    }, [arenaId, temDadosSsr, initialArena]);

    // 2. Helper puro de consulta paginada no SQL (data + faixa de horário)
    const executarConsultaReplays = useCallback(async (offset = 0) => {
        const idsDasQuadras = quadras.map(q => q.id);
        if (idsDasQuadras.length === 0) {
            return { lista: [], total: 0 };
        }

        let horaInicio = 0;
        let horaFim = 23;

        if (periodoFiltro === 'manha') {
            horaInicio = 6;
            horaFim = 11;
        } else if (periodoFiltro === 'tarde') {
            horaInicio = 12;
            horaFim = 17;
        } else if (periodoFiltro === 'noite') {
            horaInicio = 18;
            horaFim = 23;
        } else if (periodoFiltro !== 'todos') {
            const horaNum = parseInt(periodoFiltro, 10);
            if (!Number.isNaN(horaNum)) {
                horaInicio = horaNum;
                horaFim = horaNum;
            }
        }

        const ehTodasDatas = dataFiltro === 'todas';
        let inicioRange = null;
        let fimRange = null;
        let filtrosOr = null;

        if (ehTodasDatas) {
            if (periodoFiltro !== 'todos') {
                filtrosOr = diasDisponiveis
                    .map((item) => {
                        const [a, m, d] = item.dataStr.split('-').map(Number);
                        const ini = new Date(a, m - 1, d, horaInicio, 0, 0, 0).toISOString();
                        const fim = new Date(a, m - 1, d, horaFim, 59, 59, 999).toISOString();
                        return `and(criado_em.gte.${ini},criado_em.lte.${fim})`;
                    })
                    .join(',');
            }
        } else {
            const [ano, mes, dia] = dataFiltro.split('-').map(Number);
            inicioRange = new Date(ano, mes - 1, dia, horaInicio, 0, 0, 0);
            fimRange = new Date(ano, mes - 1, dia, horaFim, 59, 59, 999);
        }

        const montarQuery = (usarViewPublica) => {
            const tabela = usarViewPublica ? 'public_replays' : 'replays';
            const campos = usarViewPublica
                ? 'id, quadra_id, quadra_nome, thumbnail_url, criado_em'
                : 'id, quadra_id, thumbnail_url, criado_em, quadras(id, nome)';

            let q = supabase
                .from(tabela)
                .select(campos, { count: 'exact' })
                .order('criado_em', { ascending: false })
                .range(offset, offset + TAMANHO_PAGINA - 1);

            if (!ehTodasDatas && inicioRange && fimRange) {
                q = q
                    .gte('criado_em', inicioRange.toISOString())
                    .lte('criado_em', fimRange.toISOString());
            } else if (ehTodasDatas && filtrosOr) {
                q = q.or(filtrosOr);
            }

            if (quadraAtiva !== 'todas') {
                q = q.eq('quadra_id', quadraAtiva);
            } else {
                q = q.in('quadra_id', idsDasQuadras);
            }
            return q;
        };

        let { data, error, count } = await montarQuery(true);

        if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
            const fallback = await montarQuery(false);
            data = fallback.data;
            error = fallback.error;
            count = fallback.count;
        }

        if (error) throw error;

        const lista = data || [];
        const total = typeof count === 'number' ? count : offset + lista.length;
        return { lista, total };
    }, [quadras, dataFiltro, periodoFiltro, quadraAtiva, diasDisponiveis]);

    const aplicarQuadra = (novaQuadra) => {
        setQuadraAtiva(novaQuadra);
        setPaginaAtual(1);
    };

    const aplicarData = (novaData) => {
        setDataFiltro(novaData);
        setPaginaAtual(1);
    };

    const aplicarPeriodo = (novoPeriodo) => {
        setPeriodoFiltro(novoPeriodo);
        setPaginaAtual(1);
    };

    const redefinirFiltros = () => {
        setQuadraAtiva('todas');
        setPeriodoFiltro('todos');
        setDataFiltro(hojeStr);
        setPaginaAtual(1);
        setCalendarioAberto(false);
        setMenuHoraAberto(false);
        setMenuQuadraAberto(false);
    };

    const verTodasAsDatas = () => {
        setDataFiltro('todas');
        setPaginaAtual(1);
        setCalendarioAberto(false);
        setMenuHoraAberto(false);
        setMenuQuadraAberto(false);
    };

    const limparFiltrosEspecificos = () => {
        setQuadraAtiva('todas');
        setPeriodoFiltro('todos');
        if (dataFiltro !== hojeStr && dataFiltro !== 'todas') {
            setDataFiltro('todas');
        }
        setPaginaAtual(1);
        setCalendarioAberto(false);
        setMenuHoraAberto(false);
        setMenuQuadraAberto(false);
    };

    const recarregarReplays = () => {
        setRefreshTick((n) => n + 1);
    };

    useEffect(() => {
        if (quadras.length === 0) return;

        // Evita fetch duplicado no primeiro mount quando os filtros batem com os dados já vindos do SSR
        if (
            temDadosSsr &&
            !pulouPrimeiroFetchReplaysRef.current &&
            refreshTick === 0 &&
            quadraAtiva === 'todas' &&
            periodoFiltro === 'todos' &&
            paginaAtual === 1 &&
            (!initialDateStr || dataFiltro === initialDateStr)
        ) {
            pulouPrimeiroFetchReplaysRef.current = true;
            return;
        }
        pulouPrimeiroFetchReplaysRef.current = true;

        let cancelado = false;

        async function carregarPagina() {
            setCarregandoReplays(true);
            try {
                const offset = (paginaAtual - 1) * TAMANHO_PAGINA;
                const { lista, total } = await executarConsultaReplays(offset);
                if (!cancelado) {
                    setReplays(lista);
                    setTotalReplays(total);
                }
            } catch (err) {
                console.error('Erro ao buscar replays:', err);
            } finally {
                if (!cancelado) setCarregandoReplays(false);
            }
        }

        carregarPagina();
        return () => {
            cancelado = true;
        };
    }, [quadras.length, executarConsultaReplays, paginaAtual, temDadosSsr, quadraAtiva, periodoFiltro, dataFiltro, initialDateStr, refreshTick]);

    const totalPaginas = Math.max(1, Math.ceil(totalReplays / TAMANHO_PAGINA));

    const mudarPagina = (novaPagina) => {
        const alvo = Math.max(1, Math.min(totalPaginas, novaPagina));
        if (alvo === paginaAtual) return;
        setPaginaAtual(alvo);
        if (feedTopRef.current) {
            feedTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    };

    const paginasVisiveis = useMemo(() => {
        if (totalPaginas <= 5) {
            return Array.from({ length: totalPaginas }, (_, i) => i + 1);
        }
        const lista = [1];
        const inicio = Math.max(2, paginaAtual - 1);
        const fim = Math.min(totalPaginas - 1, paginaAtual + 1);
        if (inicio > 2) lista.push('...');
        for (let i = inicio; i <= fim; i++) lista.push(i);
        if (fim < totalPaginas - 1) lista.push('...');
        lista.push(totalPaginas);
        return lista;
    }, [totalPaginas, paginaAtual]);

    const replaysFiltrados = replays;

    const filtrosContainerRef = useRef(null);

    // Fecha os menus flutuantes com Escape ou clique fora
    useEffect(() => {
        if (!calendarioAberto && !menuHoraAberto && !menuQuadraAberto) return;

        const fecharTudo = () => {
            setCalendarioAberto(false);
            setMenuHoraAberto(false);
            setMenuQuadraAberto(false);
        };

        const onKeyDown = (e) => {
            if (e.key === 'Escape') fecharTudo();
        };

        const onPointerDown = (e) => {
            if (filtrosContainerRef.current && !filtrosContainerRef.current.contains(e.target)) {
                fecharTudo();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('touchstart', onPointerDown, { passive: true });
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('touchstart', onPointerDown);
        };
    }, [calendarioAberto, menuHoraAberto, menuQuadraAberto]);

    const filtrosPersonalizadosAtivos =
        quadraAtiva !== 'todas' || periodoFiltro !== 'todos' || dataFiltro !== hojeStr;

    // Todos os downloads passam pela composição 9:16 com marca da Arena e 4 Patrocinadores
    const abrirDownloadComMarcas = (e, id) => {
        e.stopPropagation();
        router.push(`/jogada?id=${id}&baixar=1`);
    };

    // Compartilhar link da arena
    const compartilharArena = async () => {
        const urlArena = `${window.location.origin}/arena/${arenaId}`;
        try {
            await navigator.clipboard.writeText(urlArena);
            setLinkArenaCopiado(true);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => {
                setLinkArenaCopiado(false);
                copyTimerRef.current = null;
            }, 2200);
            exibirToast('Link da arena copiado!');
            return;
        } catch {}

        if (navigator.share) {
            try {
                await navigator.share({
                    title: `${arena?.nome || 'Arena'} — FOX REPLAY`,
                    url: urlArena,
                });
                return;
            } catch {}
        }

        exibirToast('Link: ' + urlArena);
    };

    // Compartilhamento rápido
    const compartilharLance = async (e, replayId, nomeQuadra) => {
        e.stopPropagation();
        const urlLance = `${window.location.origin}/jogada?id=${replayId}`;
        const texto = `Veja o lance gravado na ${nomeQuadra || 'quadra'} da ${arena?.nome || 'Fox Replay'}:`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: `Fox Replay - Lance na ${nomeQuadra || 'quadra'}`,
                    text: texto,
                    url: urlLance,
                });
                return;
            } catch (err) {
                // Usuário cancelou ou navegador não completou
            }
        }

        try {
            await navigator.clipboard.writeText(urlLance);
            exibirToast('Link do replay copiado!');
        } catch (err) {
            exibirToast('Link: ' + urlLance);
        }
    };

    if (carregando) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-[#0B0C0E] text-[#ECF0F5]">
                <div className="text-center space-y-4">
                    <BrandLogo variant="shield" priority className="w-20 h-20 mx-auto animate-brand-pulse" />
                    <p className="text-[#9FA8B6] font-bold tracking-widest text-xs uppercase">Conectando ao Complexo...</p>
                </div>
            </div>
        );
    }

    if (erroArena || !arena) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-[#0B0C0E] text-[#ECF0F5] p-6 text-center space-y-4">
                <BrandLogo variant="shield" priority className="w-24 h-24 mx-auto" />
                <h1 className="text-lg font-black text-[#ECF0F5] uppercase">Arena não encontrada</h1>
                <p className="text-xs text-[#9FA8B6] max-w-xs leading-relaxed">
                    Não conseguimos localizar este complexo esportivo. Verifique o link ou pesquise a arena na página inicial.
                </p>
                <button
                    onClick={() => router.push('/')}
                    className="px-5 py-2.5 bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer"
                >
                    Voltar ao Início
                </button>
            </div>
        );
    }

    return (
        <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans p-4 pb-16 flex flex-col items-center relative overflow-x-hidden safe-pb">
            {/* Linhas de fundo e glow */}
            <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />
            <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-[500px] h-[400px] bg-[#F8A902]/10 rounded-full blur-[140px] pointer-events-none" />

            {/* TOAST FLUTUANTE */}
            {toastMensagem && (
                <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#18191C] text-[#ECF0F5] text-xs font-bold px-4 py-2.5 rounded-full shadow-2xl border border-[#2D3139] animate-fadeIn flex items-center gap-2 safe-pt">
                    <span>{toastMensagem}</span>
                </div>
            )}

            {/* HEADER CLEAN */}
            <header className="w-full max-w-6xl grid grid-cols-3 items-center gap-2 py-2.5 border-b border-[#2D3139] mb-4 shrink-0 relative z-20">
                <button
                    type="button"
                    onClick={() => router.push('/')}
                    className="justify-self-start btn-fox-secondary text-xs font-bold text-[#C4CCD8] hover:text-[#ECF0F5] bg-[#18191C] border border-[#2D3139] px-3 sm:px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 shadow-sm min-h-[40px] cursor-pointer"
                >
                    <IconArrowLeft className="w-3.5 h-3.5" />
                    <span>Início</span>
                </button>
                <Link href="/" className="justify-self-center flex items-center select-none group">
                    <BrandLogo
                        variant="wordmark"
                        priority
                        className="h-7 sm:h-8 w-auto transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                </Link>
                <button
                    type="button"
                    onClick={compartilharArena}
                    aria-label="Compartilhar link da arena"
                    className={`justify-self-end btn-fox-secondary text-xs font-semibold px-3 sm:px-3.5 py-2 rounded-xl inline-flex items-center justify-center gap-1.5 border min-h-[40px] cursor-pointer transition-all ${
                        linkArenaCopiado
                            ? 'bg-[#F8A902]/10 border-[#F8A902]/40 text-[#FBBF24]'
                            : 'bg-[#18191C] border-[#2D3139] text-[#C4CCD8] hover:text-[#ECF0F5]'
                    }`}
                >
                    {linkArenaCopiado ? (
                        <>
                            <IconCheck className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden sm:inline">Copiado!</span>
                        </>
                    ) : (
                        <>
                            <IconShare className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden sm:inline">Compartilhar</span>
                        </>
                    )}
                </button>
            </header>

            {/* CONTEÚDO PRINCIPAL */}
            <main className="w-full max-w-6xl relative z-10 space-y-5">

                {/* BLOCO UNIFICADO DA ARENA: BANNER + AVATAR + BARRA DE FILTROS */}
                <section
                    ref={filtrosContainerRef}
                    className="w-full relative z-30 overflow-visible bg-[#18191C] border border-[#2D3139] rounded-2xl shadow-lg shadow-black/30"
                >
                    {/* 1. BANNER DE CAPA NO TOPO */}
                    <div className="relative h-40 sm:h-48 rounded-t-2xl overflow-hidden bg-[#121316]">
                        {bannerArena ? (
                            <Image
                                src={bannerArena}
                                alt={`Capa da ${arena?.nome || 'Arena'}`}
                                fill
                                priority
                                unoptimized={!isOptimizableImageUrl(bannerArena)}
                                className="object-cover"
                            />
                        ) : (
                            <>
                                <div className="absolute inset-0 bg-gradient-to-br from-[#1C1F26] via-[#14161A] to-[#0E1013]" />
                                <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_80%_at_82%_12%,rgba(248,169,2,0.13),transparent_65%),radial-gradient(ellipse_55%_65%_at_18%_88%,rgba(236,240,245,0.05),transparent_60%)]" />
                                <div
                                    aria-hidden="true"
                                    className="absolute inset-0 pointer-events-none"
                                    style={{
                                        backgroundImage:
                                            'linear-gradient(to right, rgba(255, 255, 255, 0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.03) 1px, transparent 1px)',
                                        backgroundSize: '32px 32px',
                                    }}
                                />
                                <div
                                    aria-hidden="true"
                                    className="absolute -right-14 -top-14 w-56 h-56 rounded-full border border-white/[0.04] pointer-events-none"
                                />
                            </>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-[#18191C] via-[#18191C]/50 to-transparent pointer-events-none" />
                    </div>

                    {/* 2. IDENTIDADE DA ARENA SOBREPONDO A BASE DO BANNER */}
                    <div className="relative z-20 px-4 sm:px-6 pb-4 sm:pb-5 -mt-10 sm:-mt-12">
                        <div className="flex items-end gap-3.5 sm:gap-4">
                            <div
                                className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl shrink-0 ring-4 ring-[#18191C] border border-[#2D3139] shadow-xl shadow-black/40 overflow-hidden flex items-center justify-center ${
                                    logoArena ? 'bg-[#F6F7F9] p-1.5 sm:p-2' : 'bg-[#22242A]'
                                }`}
                            >
                                {logoArena ? (
                                    <div className="relative w-full h-full">
                                        <Image
                                            src={logoArena}
                                            alt={arena?.nome || 'Arena'}
                                            fill
                                            unoptimized={!isOptimizableImageUrl(logoArena)}
                                            className="object-contain"
                                        />
                                    </div>
                                ) : (
                                    <span className="text-[#F8A902] font-black tracking-wider text-lg sm:text-xl">
                                        {iniciaisArena}
                                    </span>
                                )}
                            </div>

                            <div className="min-w-0 pb-0.5 space-y-1.5">
                                <h1 className="text-lg sm:text-2xl font-black text-[#ECF0F5] tracking-tight uppercase leading-tight line-clamp-2 sm:truncate">
                                    {arena?.nome}
                                </h1>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9FA8B6]">
                                    {arena?.cidade && (
                                        <span className="inline-flex items-center gap-1 font-medium">
                                            <IconMapPin className="w-3.5 h-3.5 text-[#8A93A2] shrink-0" />
                                            <span>
                                                {arena.cidade}
                                                {arena.estado ? `, ${arena.estado}` : ''}
                                            </span>
                                        </span>
                                    )}
                                    {quadrasAtivasCount > 0 && (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#22242A] border border-[#2D3139] text-[11px] font-semibold text-[#C4CCD8]">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                                            {quadrasAtivasCount === 1
                                                ? '1 quadra ativa'
                                                : `${quadrasAtivasCount} quadras ativas`}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 3. BARRA DE FILTROS COMPACTA E COESA */}
                    <div className="relative z-20 border-t border-[#2D3139] bg-[#141518]/65 rounded-b-2xl px-4 sm:px-6 py-3">
                        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                            {/* Seletor de Quadras */}
                            {quadras.length > 0 && (
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMenuQuadraAberto(!menuQuadraAberto);
                                            setCalendarioAberto(false);
                                            setMenuHoraAberto(false);
                                        }}
                                        className={`min-h-[40px] max-w-[200px] sm:max-w-[220px] px-3 rounded-xl text-xs font-semibold transition-all duration-200 ease-out flex items-center gap-2 border cursor-pointer active:scale-[0.98] ${
                                            quadraAtiva !== 'todas'
                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                : menuQuadraAberto
                                                ? 'bg-[#22242A] border-[#8A93A2] text-[#ECF0F5]'
                                                : 'bg-[#22242A] border-[#2D3139] text-[#C4CCD8] hover:border-[#3E434E] hover:text-[#ECF0F5]'
                                        }`}
                                    >
                                        <span className="truncate">
                                            {quadraSelecionadaObj ? quadraSelecionadaObj.nome : 'Todas as Quadras'}
                                        </span>
                                        <span className={`shrink-0 text-[10px] opacity-60 inline-block transition-transform duration-200 ${menuQuadraAberto ? 'rotate-180' : ''}`}>▾</span>
                                    </button>

                                    {menuQuadraAberto && (
                                        <div className="absolute left-0 top-full mt-2 w-64 max-w-[calc(100vw-2.5rem)] p-2.5 bg-[#18191C]/95 backdrop-blur-md text-[#ECF0F5] rounded-2xl shadow-[0_14px_40px_-10px_rgba(0,0,0,0.75)] border border-[#2D3139] space-y-2 z-50 animate-dropdown-enter">
                                            <div className="flex items-center justify-between px-1 pb-1.5 border-b border-[#2D3139]">
                                                <span className="text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                                                    Selecionar Quadra
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setMenuQuadraAberto(false)}
                                                    aria-label="Fechar seletor de quadra"
                                                    className="w-8 h-8 rounded-lg hover:bg-[#22242A] text-[#9FA8B6] hover:text-[#ECF0F5] flex items-center justify-center text-base font-bold transition-all cursor-pointer"
                                                >
                                                    ×
                                                </button>
                                            </div>

                                            <div className="flex flex-col gap-1 max-h-[220px] overflow-y-auto overscroll-contain scrollbar-none">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        aplicarQuadra('todas');
                                                        setMenuQuadraAberto(false);
                                                    }}
                                                    className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold transition-all text-left flex items-center justify-between cursor-pointer border ${
                                                        quadraAtiva === 'todas'
                                                            ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                            : 'border-transparent hover:bg-[#22242A] text-[#C4CCD8]'
                                                    }`}
                                                >
                                                    <span className="truncate">Todas as Quadras</span>
                                                    {quadraAtiva === 'todas' && <span className="text-xs text-[#FBBF24]">✓</span>}
                                                </button>

                                                {quadras.map((q) => {
                                                    const selecionada = quadraAtiva === q.id;
                                                    return (
                                                        <button
                                                            key={q.id}
                                                            type="button"
                                                            onClick={() => {
                                                                aplicarQuadra(q.id);
                                                                setMenuQuadraAberto(false);
                                                            }}
                                                            className={`min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold transition-all text-left flex items-center justify-between cursor-pointer border ${
                                                                selecionada
                                                                    ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                                    : 'border-transparent hover:bg-[#22242A] text-[#C4CCD8]'
                                                            }`}
                                                        >
                                                            <span className="truncate">{q.nome}</span>
                                                            {selecionada && <span className="text-xs text-[#FBBF24]">✓</span>}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Grupo segmentado: Data (Hoje | Data ▾) */}
                            <div className="relative">
                                <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0C0E] border border-[#2D3139] gap-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            aplicarData(hojeStr);
                                            setCalendarioAberto(false);
                                            setMenuHoraAberto(false);
                                            setMenuQuadraAberto(false);
                                        }}
                                        className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-all duration-200 ease-out cursor-pointer border ${
                                            dataFiltro === hojeStr
                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                : 'border-transparent text-[#9FA8B6] hover:text-[#ECF0F5] hover:bg-[#22242A]/70'
                                        }`}
                                    >
                                        Hoje
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCalendarioAberto(!calendarioAberto);
                                            setMenuHoraAberto(false);
                                            setMenuQuadraAberto(false);
                                        }}
                                        className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all duration-200 ease-out inline-flex items-center gap-1.5 cursor-pointer border ${
                                            dataFiltro !== hojeStr
                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                : calendarioAberto
                                                ? 'bg-[#22242A] border-[#8A93A2] text-[#ECF0F5]'
                                                : 'border-transparent text-[#9FA8B6] hover:text-[#ECF0F5] hover:bg-[#22242A]/70'
                                        }`}
                                    >
                                        <IconCalendar className="w-3.5 h-3.5 opacity-80 shrink-0" />
                                        <span>
                                            {dataFiltro === 'todas'
                                                ? 'Todas'
                                                : dataFiltro !== hojeStr
                                                ? formatarDataAmigavel(dataFiltro)
                                                : 'Data'}
                                        </span>
                                        <span className={`text-[10px] opacity-60 transition-transform duration-200 ${calendarioAberto ? 'rotate-180' : ''}`}>▾</span>
                                    </button>
                                </div>

                                {calendarioAberto && (
                                    <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-2 w-64 sm:w-72 max-w-[calc(100vw-2.5rem)] p-3 bg-[#18191C]/95 backdrop-blur-md text-[#ECF0F5] rounded-2xl shadow-[0_14px_40px_-10px_rgba(0,0,0,0.75)] border border-[#2D3139] space-y-2 z-50 animate-dropdown-enter">
                                        <div className="flex items-center justify-between border-b border-[#2D3139] pb-2">
                                            <span className="text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                                                Últimos 5 Dias
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setCalendarioAberto(false)}
                                                aria-label="Fechar seletor de datas"
                                                className="w-8 h-8 rounded-lg hover:bg-[#22242A] text-[#9FA8B6] hover:text-[#ECF0F5] flex items-center justify-center text-base font-bold transition-all cursor-pointer"
                                            >
                                                ×
                                            </button>
                                        </div>

                                        <div className="space-y-1">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    aplicarData('todas');
                                                    setCalendarioAberto(false);
                                                }}
                                                className={`w-full min-h-[40px] py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-between cursor-pointer border ${
                                                    dataFiltro === 'todas'
                                                        ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                        : 'bg-[#0B0C0E] hover:bg-[#22242A] text-[#C4CCD8] border-[#2D3139]'
                                                }`}
                                            >
                                                <span>Todas as datas</span>
                                                <span className={`text-[10px] ${dataFiltro === 'todas' ? 'text-[#FBBF24]/80' : 'text-[#8A93A2]'}`}>
                                                    Últimos 5 dias
                                                </span>
                                            </button>

                                            {diasDisponiveis.map((item) => {
                                                const selecionado = dataFiltro === item.dataStr;
                                                return (
                                                    <button
                                                        type="button"
                                                        key={item.dataStr}
                                                        onClick={() => {
                                                            aplicarData(item.dataStr);
                                                            setCalendarioAberto(false);
                                                        }}
                                                        className={`w-full min-h-[40px] py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-between cursor-pointer border ${
                                                            selecionado
                                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                                : 'bg-[#0B0C0E] hover:bg-[#22242A] text-[#C4CCD8] border-[#2D3139]'
                                                        }`}
                                                    >
                                                        <span className="flex items-center gap-2">
                                                            {item.ehHoje && (
                                                                <span className={`w-1.5 h-1.5 rounded-full ${selecionado ? 'bg-[#FBBF24]' : 'bg-[#F8A902]'}`} />
                                                            )}
                                                            <span>{item.rotulo}</span>
                                                        </span>
                                                        <span className={`text-[11px] font-mono ${selecionado ? 'text-[#FBBF24]/85' : 'text-[#8A93A2]'}`}>
                                                            {item.dataCurta}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <p className="text-[10px] text-[#8A93A2] font-medium pt-0.5">
                                            Retenção em nuvem de 5 dias para gravação e download.
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* Grupo segmentado: Horário (Todos | Horário ▾) */}
                            <div className="relative">
                                <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0C0E] border border-[#2D3139] gap-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            aplicarPeriodo('todos');
                                            setMenuHoraAberto(false);
                                            setCalendarioAberto(false);
                                            setMenuQuadraAberto(false);
                                        }}
                                        className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-all duration-200 ease-out cursor-pointer border ${
                                            periodoFiltro === 'todos'
                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                : 'border-transparent text-[#9FA8B6] hover:text-[#ECF0F5] hover:bg-[#22242A]/70'
                                        }`}
                                    >
                                        Todos
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMenuHoraAberto(!menuHoraAberto);
                                            setCalendarioAberto(false);
                                            setMenuQuadraAberto(false);
                                        }}
                                        className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all duration-200 ease-out inline-flex items-center gap-1.5 cursor-pointer border ${
                                            periodoFiltro !== 'todos'
                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                : menuHoraAberto
                                                ? 'bg-[#22242A] border-[#8A93A2] text-[#ECF0F5]'
                                                : 'border-transparent text-[#9FA8B6] hover:text-[#ECF0F5] hover:bg-[#22242A]/70'
                                        }`}
                                    >
                                        <IconClock className="w-3.5 h-3.5 opacity-80 shrink-0" />
                                        <span>{rotuloHoraSelecionada}</span>
                                    </button>
                                </div>

                                {menuHoraAberto && (
                                    <div className="absolute left-0 top-full mt-2 w-64 sm:w-72 max-w-[calc(100vw-2.5rem)] p-3 bg-[#18191C]/95 backdrop-blur-md text-[#ECF0F5] rounded-2xl shadow-[0_14px_40px_-10px_rgba(0,0,0,0.75)] border border-[#2D3139] space-y-2.5 z-50 animate-dropdown-enter">
                                        <div className="flex items-center justify-between border-b border-[#2D3139] pb-2">
                                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                                                <IconClock className="w-3.5 h-3.5 text-[#8A93A2]" />
                                                <span>Filtrar por Horário</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setMenuHoraAberto(false)}
                                                aria-label="Fechar seletor de horários"
                                                className="w-8 h-8 rounded-lg hover:bg-[#22242A] text-[#9FA8B6] hover:text-[#ECF0F5] flex items-center justify-center text-base font-bold transition-all cursor-pointer"
                                            >
                                                ×
                                            </button>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                aplicarPeriodo('todos');
                                                setMenuHoraAberto(false);
                                            }}
                                            className={`w-full min-h-[40px] py-2 px-3 rounded-lg text-xs font-semibold transition-all text-center flex items-center justify-center cursor-pointer border ${
                                                periodoFiltro === 'todos'
                                                    ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                    : 'bg-[#0B0C0E] hover:bg-[#22242A] text-[#C4CCD8] border-[#2D3139]'
                                            }`}
                                        >
                                            <span>Todos os horários do dia</span>
                                        </button>

                                        <div className="grid grid-cols-2 gap-1 max-h-[220px] overflow-y-auto overscroll-contain pr-0.5 scrollbar-none">
                                            {faixasHorario.map((faixa) => {
                                                const selecionado = periodoFiltro === faixa.id;
                                                return (
                                                    <button
                                                        type="button"
                                                        key={faixa.id}
                                                        onClick={() => {
                                                            aplicarPeriodo(faixa.id);
                                                            setMenuHoraAberto(false);
                                                        }}
                                                        className={`min-h-[40px] py-2 px-2 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center text-center cursor-pointer border ${
                                                            selecionado
                                                                ? 'bg-[#F8A902]/15 border-[#F8A902]/40 text-[#FBBF24] font-bold'
                                                                : 'bg-[#0B0C0E] hover:bg-[#22242A] text-[#C4CCD8] border-[#2D3139]'
                                                        }`}
                                                    >
                                                        {faixa.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {filtrosPersonalizadosAtivos && (
                                <button
                                    type="button"
                                    onClick={redefinirFiltros}
                                    title="Limpar todos os filtros"
                                    aria-label="Limpar todos os filtros"
                                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#9FA8B6] hover:text-[#ECF0F5] hover:bg-[#22242A] border border-transparent hover:border-[#2D3139] transition-all inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                    <IconRefresh className="w-3.5 h-3.5" />
                                    <span>Limpar</span>
                                </button>
                            )}

                            {!carregandoReplays && totalReplays > 0 && (
                                <span className="md:ml-auto text-xs font-medium text-[#8A93A2] whitespace-nowrap">
                                    {totalReplays} {totalReplays === 1 ? 'lance' : 'lances'}
                                </span>
                            )}
                        </div>
                    </div>
                </section>

                {/* ============================================================ */}
                {/* 3. FEED DE REPLAYS (GRID RESPONSIVO ATÉ 4 COLUNAS NO DESKTOP)*/}
                {/* ============================================================ */}
                <ArenaReplaysGrid
                    feedTopRef={feedTopRef}
                    carregandoReplays={carregandoReplays}
                    replaysFiltrados={replaysFiltrados}
                    redefinirFiltros={redefinirFiltros}
                    abrirDownloadComMarcas={abrirDownloadComMarcas}
                    compartilharLance={compartilharLance}
                    totalPaginas={totalPaginas}
                    paginaAtual={paginaAtual}
                    tamanhoPagina={TAMANHO_PAGINA}
                    totalReplays={totalReplays}
                    paginasVisiveis={paginasVisiveis}
                    mudarPagina={mudarPagina}
                    quadraAtiva={quadraAtiva}
                    quadraSelecionadaNome={quadraSelecionadaObj?.nome || null}
                    dataFiltro={dataFiltro}
                    hojeStr={hojeStr}
                    ontemStr={ontemStr}
                    dataFiltroLabel={formatarDataAmigavel(dataFiltro)}
                    periodoFiltro={periodoFiltro}
                    horarioSelecionadoLabel={horarioSelecionadoLabel}
                    verTodasAsDatas={verTodasAsDatas}
                    limparFiltrosEspecificos={limparFiltrosEspecificos}
                    recarregarReplays={recarregarReplays}
                />

                <footer className="pt-8 text-center space-y-2.5">
                    <nav aria-label="Links legais" className="flex items-center justify-center gap-4 text-[11px] font-medium text-[#9FA8B6]">
                        <Link href="/termos" className="hover:text-[#ECF0F5] underline-offset-2 hover:underline transition-colors">
                            Termos de Uso
                        </Link>
                        <span className="text-[#2D3139]" aria-hidden="true">•</span>
                        <Link href="/privacidade" className="hover:text-[#ECF0F5] underline-offset-2 hover:underline transition-colors">
                            Política de Privacidade
                        </Link>
                    </nav>
                    <div className="flex items-center justify-center gap-2 pt-1">
                        <span className="text-[9px] text-[#8A93A2] tracking-widest uppercase font-bold">
                            Powered by
                        </span>
                        <BrandLogo variant="wordmark" className="h-4 w-auto" />
                    </div>
                </footer>
            </main>
        </div>
    );
}

export default function PortalArenaUnificado(props) {
    return (
        <Suspense
            fallback={
                <div className="flex items-center justify-center min-h-screen bg-[#0B0C0E] text-[#ECF0F5]">
                    <div className="text-center space-y-4">
                        <BrandLogo variant="shield" priority className="w-20 h-20 mx-auto animate-brand-pulse" />
                        <p className="text-[#9FA8B6] font-bold tracking-widest text-xs uppercase">
                            Conectando ao Complexo...
                        </p>
                    </div>
                </div>
            }
        >
            <ConteudoPortalArena {...props} />
        </Suspense>
    );
}
