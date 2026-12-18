'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { isOptimizableImageUrl } from '@/lib/validators';
import { IconDownload, IconShare } from '@/components/icons';
import JogadaModals from './components/JogadaModals';
import LoadingJogada from './loading';

// Ícones SVG minimalistas padronizados com a página da Arena
function IconArrowLeft({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 18-6-6 6-6" />
        </svg>
    );
}

function IconClock({ className = "w-3 h-3" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
        </svg>
    );
}

function IconStar({ filled = false, className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
    );
}

function IconCheck({ className = "w-4 h-4" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
        </svg>
    );
}

function IconShield({ className = "w-3.5 h-3.5" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
        </svg>
    );
}

// Componente interno que consome os parâmetros da URL e renderiza o player otimizado
function ConteudoJogada() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const jogadaId = searchParams.get('id');
    const querBaixar = searchParams.get('baixar') === '1';

    const [dados, setDados] = useState(null);
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState(null);
    const [baixando, setBaixando] = useState(false);
    const [downloadSolicitado, setDownloadSolicitado] = useState(false);
    const [downloadConcluido, setDownloadConcluido] = useState(false);
    const [toastMensagem, setToastMensagem] = useState(null);
    const [salvoFavorito, setSalvoFavorito] = useState(false);
    const [modalPerfilAberto, setModalPerfilAberto] = useState(false);
    const [modalPrivacidadeAberto, setModalPrivacidadeAberto] = useState(false);
    const [emTelaCheia, setEmTelaCheia] = useState(false);
    const [telaCheiaSimulada, setTelaCheiaSimulada] = useState(false);
    const [exportState, setExportState] = useState(null);
    const [erroVideo, setErroVideo] = useState(false);
    const [renovandoPlayback, setRenovandoPlayback] = useState(false);
    const playerContainerRef = useRef(null);
    const toastTimerRef = useRef(null);
    const modalPerfilTimerRef = useRef(null);
    const downloadConcluidoTimerRef = useRef(null);

    useEffect(() => {
        const onFsChange = () => {
            setEmTelaCheia(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
        };
        document.addEventListener('fullscreenchange', onFsChange);
        document.addEventListener('webkitfullscreenchange', onFsChange);
        return () => {
            document.removeEventListener('fullscreenchange', onFsChange);
            document.removeEventListener('webkitfullscreenchange', onFsChange);
        };
    }, []);

    const estaEmTelaCheia = emTelaCheia || telaCheiaSimulada;

    const alternarTelaCheia = async () => {
        const el = playerContainerRef.current;
        if (!el) return;
        try {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                if (document.exitFullscreen) {
                    await document.exitFullscreen();
                } else if (document.webkitExitFullscreen) {
                    document.webkitExitFullscreen();
                }
                return;
            }
            if (telaCheiaSimulada) {
                setTelaCheiaSimulada(false);
                return;
            }
            if (el.requestFullscreen) {
                await el.requestFullscreen();
            } else if (el.webkitRequestFullscreen) {
                el.webkitRequestFullscreen();
            } else {
                // Fallback universal (ex.: iPhone Safari) mantendo vídeo + logos juntos
                setTelaCheiaSimulada(true);
            }
        } catch {
            setTelaCheiaSimulada((prev) => !prev);
        }
    };

    const exibirToast = useCallback((msg) => {
        if (toastTimerRef.current) {
            clearTimeout(toastTimerRef.current);
        }
        setToastMensagem(msg);
        toastTimerRef.current = setTimeout(() => {
            setToastMensagem(null);
            toastTimerRef.current = null;
        }, 3000);
    }, []);

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) {
                clearTimeout(toastTimerRef.current);
                toastTimerRef.current = null;
            }
            if (modalPerfilTimerRef.current) {
                clearTimeout(modalPerfilTimerRef.current);
                modalPerfilTimerRef.current = null;
            }
            if (downloadConcluidoTimerRef.current) {
                clearTimeout(downloadConcluidoTimerRef.current);
                downloadConcluidoTimerRef.current = null;
            }
        };
    }, []);

    // Verifica se já está nos favoritos
    useEffect(() => {
        if (!jogadaId) return;
        const timer = setTimeout(() => {
            try {
                const salvos = JSON.parse(localStorage.getItem('fox_lances_salvos') || '[]');
                const jaSalvo = salvos.some(item => item.id === jogadaId);
                setSalvoFavorito(jaSalvo);
            } catch (e) {}
        }, 0);
        return () => clearTimeout(timer);
    }, [jogadaId]);

    const alternarFavorito = async () => {
        if (!dados) return;
        try {
            let salvos = JSON.parse(localStorage.getItem('fox_lances_salvos') || '[]');
            const { data: { user } } = await supabase.auth.getUser();

            if (salvoFavorito) {
                salvos = salvos.filter(item => item.id !== jogadaId);
                setSalvoFavorito(false);
                if (user) {
                    try {
                        await supabase
                            .from('favoritos')
                            .delete()
                            .eq('usuario_id', user.id)
                            .eq('replay_id', jogadaId);
                    } catch (e) {}
                }
                exibirToast('Lance removido do seu perfil.');
            } else {
                salvos.unshift({
                    id: dados.id,
                    nomeArena: dados.nomeArena,
                    nomeQuadra: dados.nomeQuadra,
                    thumbnailUrl: dados.thumbnailUrl || null,
                    criadoEm: dados.criadoEm
                });
                setSalvoFavorito(true);

                if (user) {
                    try {
                        await supabase
                            .from('favoritos')
                            .upsert(
                                { usuario_id: user.id, replay_id: dados.id },
                                { onConflict: 'usuario_id,replay_id' }
                            );
                    } catch (e) {}
                    exibirToast('Lance salvo permanente no seu perfil!');
                } else {
                    exibirToast('Lance salvo no seu perfil!');
                    if (modalPerfilTimerRef.current) {
                        clearTimeout(modalPerfilTimerRef.current);
                    }
                    modalPerfilTimerRef.current = setTimeout(() => {
                        setModalPerfilAberto(true);
                        modalPerfilTimerRef.current = null;
                    }, 600);
                }
            }
            localStorage.setItem('fox_lances_salvos', JSON.stringify(salvos));
        } catch (e) {
            console.error(e);
        }
    };

    const carregarPlayback = useCallback(async ({ signal, registrarView = false } = {}) => {
        if (!jogadaId) {
            throw new Error('Nenhuma jogada foi identificada neste link.');
        }

        let contarView = registrarView;
        if (contarView) {
            try {
                const chaveView = `fox_view_${jogadaId}`;
                if (sessionStorage.getItem(chaveView)) {
                    contarView = false;
                } else {
                    sessionStorage.setItem(chaveView, '1');
                }
            } catch {}
        }

        const qs = contarView ? '' : '?countView=0';
        const resPlayback = await fetch(`/api/replays/${encodeURIComponent(jogadaId)}/playback${qs}`, {
            cache: 'no-store',
            signal,
        });

        if (resPlayback.ok) {
            const payload = await resPlayback.json();

            if (payload.arenaId) {
                try {
                    localStorage.setItem('fox_ultima_arena', JSON.stringify({
                        id: payload.arenaId,
                        nome: payload.nomeArena,
                        cidade: payload.cidadeArena
                    }));
                } catch (e) {}
            }

            return {
                dadosReplay: {
                    id: payload.id,
                    videoUrl: payload.playbackUrl,
                    thumbnailUrl: payload.thumbnailUrl || null,
                    status: payload.status || 'ready',
                    hasRawKey: Boolean(payload.hasRawKey),
                    brandingVersion: payload.brandingVersion || null,
                    criadoEm: payload.criadoEm,
                    quadraId: payload.quadraId,
                    nomeQuadra: payload.nomeQuadra || 'Quadra Monitorada',
                    arenaId: payload.arenaId,
                    nomeArena: payload.nomeArena || 'Arena Parceira',
                    cidadeArena: payload.cidadeArena || '',
                    logoArena: payload.logoArena || null,
                    logoVideoArena: payload.logoVideoArena || payload.logoArena || null,
                    foxLogoUrl: payload.foxLogoUrl || '/images/logo-fox-escudo.png?v=2026-shield-v3',
                    patrocinadores: payload.patrocinadores || [],
                },
                exportStatus: payload.exportStatus || null,
            };
        }

        if (resPlayback.status === 404 || resPlayback.status === 400) {
            throw new Error('Replay não encontrado.');
        }

        throw new Error('Falha ao carregar dados de reprodução.');
    }, [jogadaId]);

    useEffect(() => {
        let cancelado = false;
        const controller = new AbortController();

        async function buscarDadosJogada() {
            if (!jogadaId) {
                if (!cancelado) {
                    setErro('Nenhuma jogada foi identificada neste link.');
                    setCarregando(false);
                }
                return;
            }

            try {
                const { dadosReplay, exportStatus } = await carregarPlayback({
                    signal: controller.signal,
                    registrarView: true,
                });

                if (!cancelado) {
                    setDados(dadosReplay);
                    setErroVideo(false);
                    setDownloadSolicitado(false);
                    if (exportStatus) {
                        setExportState(exportStatus);
                    }
                }
            } catch (err) {
                if (err?.name === 'AbortError') return;
                console.error(err);
                if (!cancelado) {
                    setErro('Não foi possível carregar este replay. O vídeo pode ter sido removido ou o link expirou.');
                }
            } finally {
                if (!cancelado) {
                    setCarregando(false);
                }
            }
        }

        buscarDadosJogada();
        return () => {
            cancelado = true;
            controller.abort();
        };
    }, [jogadaId, carregarPlayback]);

    const tentarRenovarPlayback = async () => {
        if (!jogadaId || renovandoPlayback) return;
        setRenovandoPlayback(true);
        try {
            const { dadosReplay } = await carregarPlayback({ registrarView: false });
            setDados(dadosReplay);
            setErroVideo(false);
            exibirToast('Link do vídeo renovado!');
        } catch (err) {
            exibirToast(err?.message || 'Não foi possível recarregar o vídeo agora.');
        } finally {
            setRenovandoPlayback(false);
        }
    };

    const marcarDownloadConcluido = useCallback(() => {
        if (downloadConcluidoTimerRef.current) {
            clearTimeout(downloadConcluidoTimerRef.current);
        }
        setDownloadConcluido(true);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
                navigator.vibrate(20);
            } catch {}
        }
        downloadConcluidoTimerRef.current = setTimeout(() => {
            setDownloadConcluido(false);
            downloadConcluidoTimerRef.current = null;
        }, 4000);
    }, []);

    const dispararDownload = useCallback((urlDownload, nomeArquivo) => {
        const link = document.createElement('a');
        link.href = urlDownload;
        link.download = nomeArquivo;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        marcarDownloadConcluido();
    }, [marcarDownloadConcluido]);

    const exportStatus = exportState?.status || null;
    const exportId = exportState?.exportId || null;

    // Polling da exportação em dois modos:
    // - Ativo (downloadSolicitado === true): backoff rápido a partir de 700ms e dispara download ao concluir
    // - Silencioso (downloadSolicitado === false): acompanha pré-render em segundo plano sem baixar sozinho
    useEffect(() => {
        const emFila = exportStatus === 'pending' || exportStatus === 'processing';
        if (!dados?.id || !emFila) return;

        let cancelado = false;
        let timerId = null;
        let activeController = null;
        let tentativas = 0;
        const inicioMs = Date.now();
        const modoAtivo = downloadSolicitado;
        const maxTentativas = modoAtivo ? 45 : 12;
        const maxDuracaoMs = 120_000;

        const calcularAtrasoMs = (n) => {
            const proximoTick = n + 1;
            if (modoAtivo) {
                if (proximoTick <= 6) return 700;
                if (proximoTick <= 14) return 1200;
                if (proximoTick <= 24) return 2000;
                return 3500;
            }
            if (proximoTick <= 6) return 2500;
            return 4000;
        };

        const agendarProximo = () => {
            if (cancelado) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            timerId = setTimeout(executarTick, calcularAtrasoMs(tentativas));
        };

        const executarTick = async () => {
            if (cancelado) return;
            if (typeof document !== 'undefined' && document.hidden) return;

            tentativas += 1;
            if (tentativas > maxTentativas || Date.now() - inicioMs > maxDuracaoMs) {
                if (modoAtivo) {
                    setBaixando(false);
                    setDownloadSolicitado(false);
                    setExportState((prev) => ({
                        ...(prev || {}),
                        status: 'failed',
                        errorMessage: 'Tempo limite excedido ao preparar o vídeo. Tente novamente.',
                    }));
                    exibirToast('Tempo limite excedido ao preparar o vídeo. Tente novamente.');
                }
                return;
            }

            activeController = new AbortController();
            try {
                const query = exportId ? `?exportId=${encodeURIComponent(exportId)}` : '';
                const res = await fetch(`/api/replays/${dados.id}/export${query}`, {
                    cache: 'no-store',
                    signal: activeController.signal,
                });

                if (cancelado) return;
                if (!res.ok) {
                    agendarProximo();
                    return;
                }

                const payload = await res.json();
                if (cancelado) return;

                if (payload.status === 'failed') {
                    if (modoAtivo) {
                        setExportState((prev) => ({ ...(prev || {}), ...payload }));
                        setBaixando(false);
                        setDownloadSolicitado(false);
                        exibirToast(payload.errorMessage || 'Falha ao exportar vídeo. Tente novamente.');
                    }
                    return;
                }

                setExportState((prev) => ({ ...(prev || {}), ...payload }));

                if (payload.status === 'ready' && payload.downloadUrl) {
                    if (modoAtivo) {
                        const arenaSanitizada = (dados.nomeArena || 'arena').toLowerCase().replace(/[^a-z0-9]/g, '-');
                        const nomeArquivo = `fox-replay-${arenaSanitizada}-${dados.id.substring(0, 8)}.mp4`;
                        dispararDownload(payload.downloadUrl, nomeArquivo);
                        setBaixando(false);
                        setDownloadSolicitado(false);
                        exibirToast('Exportação pronta! Download iniciado.');
                    }
                    return;
                }

                agendarProximo();
            } catch (err) {
                if (err?.name === 'AbortError' || cancelado) return;
                agendarProximo();
            }
        };

        const onVisibilityChange = () => {
            if (cancelado) return;
            if (document.hidden) {
                if (timerId) {
                    clearTimeout(timerId);
                    timerId = null;
                }
            } else if (!timerId) {
                agendarProximo();
            }
        };

        document.addEventListener('visibilitychange', onVisibilityChange);
        agendarProximo();

        return () => {
            cancelado = true;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            if (timerId) clearTimeout(timerId);
            if (activeController) activeController.abort();
        };
    }, [dados?.id, dados?.nomeArena, exportStatus, exportId, downloadSolicitado, exibirToast, dispararDownload]);

    // Fecha modais e tela cheia simulada ao pressionar Escape
    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setModalPerfilAberto(false);
                setModalPrivacidadeAberto(false);
                setTelaCheiaSimulada(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    // Exportação sob demanda + download direto do MP4 personalizado
    const baixarVideo = async () => {
        if (!dados?.id) return;
        const arenaSanitizada = (dados.nomeArena || 'arena').toLowerCase().replace(/[^a-z0-9]/g, '-');
        const nomeArquivo = `fox-replay-${arenaSanitizada}-${jogadaId ? jogadaId.substring(0, 8) : 'lance'}.mp4`;

        // Replay legado pré-V6 ou exportação já concluída: baixa imediatamente
        if (!dados.hasRawKey) {
            dispararDownload(`/api/replays/${dados.id}/download`, nomeArquivo);
            exibirToast('Download iniciado!');
            return;
        }

        if (exportState?.status === 'ready' && exportState.downloadUrl) {
            dispararDownload(exportState.downloadUrl, nomeArquivo);
            exibirToast('Download iniciado!');
            return;
        }

        setDownloadSolicitado(true);
        setBaixando(true);
        try {
            const res = await fetch(`/api/replays/${dados.id}/export`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ export_profile: 'reels_1080x1920' }),
            });
            const payload = await res.json();

            if (!res.ok) {
                throw new Error(payload?.error || 'Não foi possível iniciar a exportação.');
            }

            setExportState(payload);

            if (payload.status === 'ready' && payload.downloadUrl) {
                dispararDownload(payload.downloadUrl, nomeArquivo);
                setBaixando(false);
                setDownloadSolicitado(false);
                exibirToast('Download iniciado!');
            } else {
                exibirToast('Preparando seu vídeo personalizado em HD...');
            }
        } catch (err) {
            setBaixando(false);
            setDownloadSolicitado(false);
            exibirToast(err?.message || 'Erro ao solicitar exportação.');
        }
    };

    const compartilharNativo = async () => {
        const urlLance = window.location.href;
        const texto = `Olha que lance incrível na ${dados?.nomeQuadra} da ${dados?.nomeArena}! Assista no Fox Replay:`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: `Fox Replay - Lance na ${dados?.nomeArena}`,
                    text: texto,
                    url: urlLance,
                });
                return;
            } catch (err) {
                if (err?.name === 'AbortError') return;
            }
        }

        await copiarLink();
    };

    const copiarLink = async () => {
        try {
            await navigator.clipboard.writeText(window.location.href);
            exibirToast('Link copiado! Cole no WhatsApp ou onde preferir.');
        } catch (err) {
            const texto = encodeURIComponent(
                `Olha esse lance na ${dados?.nomeQuadra} (${dados?.nomeArena})!\n\nAssista ou baixe aqui:\n${window.location.href}`
            );
            window.open(`https://api.whatsapp.com/send?text=${texto}`, '_blank', 'noopener,noreferrer');
        }
    };

    const voltarParaArena = () => {
        if (dados?.arenaId) {
            let destino = `/arena/${dados.arenaId}`;
            try {
                sessionStorage.setItem('fox_voltando_jogada', '1');
                const raw = sessionStorage.getItem(`fox_filtros_arena_${dados.arenaId}`);
                if (raw) {
                    const f = JSON.parse(raw);
                    const params = new URLSearchParams();
                    if (f.quadra && f.quadra !== 'todas') params.set('quadra', f.quadra);
                    if (f.data) params.set('data', f.data);
                    if (f.hora && f.hora !== 'todos') params.set('hora', f.hora);
                    if (f.pagina && f.pagina > 1) params.set('pagina', String(f.pagina));
                    const qs = params.toString();
                    if (qs) destino = `${destino}?${qs}`;
                }
            } catch {}
            router.push(destino);
        } else {
            router.push('/');
        }
    };

    if (carregando) {
        return <LoadingJogada />;
    }

    if (erro) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-zinc-50 p-6 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-zinc-900 text-amber-400 flex items-center justify-center font-black text-xl shadow-sm">
                    FR
                </div>
                <h1 className="text-lg font-black text-zinc-900 uppercase tracking-wide">Lance Indisponível</h1>
                <p className="text-zinc-500 text-xs max-w-xs leading-relaxed">{erro}</p>
                <button
                    onClick={() => router.push('/')}
                    className="px-5 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all cursor-pointer"
                >
                    Voltar para o Início
                </button>
            </div>
        );
    }

    const dataLance = dados?.criadoEm ? new Date(dados.criadoEm) : null;
    const horarioFormatado = dataLance
        ? dataLance.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : null;

    const dataExpiracao = dataLance ? new Date(dataLance.getTime() + 5 * 24 * 60 * 60 * 1000) : null;
    const expiracaoFormatada = dataExpiracao
        ? dataExpiracao.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
        : null;

    const exportando = Boolean(
        baixando ||
        (downloadSolicitado && (exportState?.status === 'pending' || exportState?.status === 'processing'))
    );
    const jaTemMarcasNoVideo = Boolean(dados?.videoUrl?.includes('/final/'));
    const topLogoPct = dados?.brandingVersion?.config?.fox_logo?.top_pct ?? 11.5;
    const patrocinadoresAtivos = Array.isArray(dados?.patrocinadores)
        ? dados.patrocinadores
              .filter((p) => p && p.ativo !== false && (p.logo_url || p.nome))
              .slice(0, 4)
        : [];

    return (
        <div className="min-h-dvh bg-zinc-50 text-zinc-900 font-sans p-4 pb-14 flex flex-col items-center relative overflow-x-hidden safe-pb">
            {/* Grid de fundo sutil (sem blurs pesados para scroll 60fps fluido) */}
            <div className="absolute inset-0 bg-[linear-gradient(to_right,#e4e4e7_1px,transparent_1px),linear-gradient(to_bottom,#e4e4e7_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-50 pointer-events-none" />

            {/* TOAST FLUTUANTE */}
            {toastMensagem && (
                <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-zinc-900 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-xl border border-zinc-700 animate-fadeIn safe-pt">
                    {toastMensagem}
                </div>
            )}

            {/* HEADER CLEAN COM BOTÃO VOLTAR PADRONIZADO */}
            <header className="w-full max-w-xl flex justify-between items-center py-2.5 border-b border-zinc-200/80 mb-3.5 shrink-0 relative z-20">
                <button
                    onClick={voltarParaArena}
                    className="text-xs font-bold text-zinc-600 hover:text-zinc-950 transition-all duration-200 ease-out bg-white border border-zinc-200 px-3.5 py-2 rounded-xl flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] min-h-[48px] min-w-[48px] cursor-pointer"
                >
                    <IconArrowLeft className="w-4 h-4" />
                    <span>Voltar</span>
                </button>
                <div className="flex items-center gap-2 select-none cursor-pointer" onClick={() => router.push('/')}>
                    <Image src="/logo-fox.jpeg" alt="Logo Fox Replay" width={22} height={22} priority className="h-5.5 w-5.5 object-cover rounded-md border border-zinc-200" />
                    <h2 className="text-xs font-black tracking-widest text-zinc-900 uppercase">
                        FOX <span className="text-amber-500">REPLAY</span>
                    </h2>
                </div>
                <div className="w-[65px] h-[28px] opacity-0 pointer-events-none" />
            </header>

            <main className="w-full max-w-xl relative z-10 space-y-3.5">

                {/* CARD PRINCIPAL CLEAN DO REPLAY */}
                <div className="bg-white border border-zinc-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">

                    {/* Cabeçalho Compacto do Lance: Arena, Quadra e Horário */}
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-100">
                        <div className="flex items-center gap-2.5 min-w-0">
                            {dados?.logoArena ? (
                                <Image
                                    src={dados.logoArena}
                                    alt={dados.nomeArena || 'Arena'}
                                    width={40}
                                    height={40}
                                    unoptimized={!isOptimizableImageUrl(dados.logoArena)}
                                    className="w-9 h-9 rounded-xl object-cover border border-zinc-200 shrink-0"
                                />
                            ) : (
                                <div className="w-9 h-9 rounded-xl bg-zinc-900 text-amber-400 flex items-center justify-center font-black text-xs shrink-0">
                                    FR
                                </div>
                            )}
                            <div className="min-w-0">
                                <h1 className="text-sm sm:text-base font-black text-zinc-900 tracking-tight uppercase truncate">
                                    {dados?.nomeArena}
                                </h1>
                                <p className="text-[11px] font-semibold text-zinc-500 truncate">
                                    {dados?.nomeQuadra}{dados?.cidadeArena ? ` • ${dados.cidadeArena}` : ''}
                                </p>
                            </div>
                        </div>

                        {horarioFormatado && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-zinc-100 text-zinc-700 border border-zinc-200/80 shrink-0">
                                <IconClock className="w-3 h-3 text-zinc-400" />
                                <span>{horarioFormatado}</span>
                            </span>
                        )}
                    </div>

                    {/* PRÉ-VISUALIZAÇÃO REELS 9:16 TELA CHEIA UNIVERSAL (ZERO ZOOM INDEVIDO + LOGOS SOBREPOSTAS) */}
                    <div
                        ref={playerContainerRef}
                        className={`${
                            telaCheiaSimulada
                                ? 'fixed inset-0 z-50 w-full h-dvh rounded-none border-0 flex items-center justify-center bg-black p-2 safe-pt safe-pb'
                                : emTelaCheia
                                ? 'w-full h-full max-w-none max-h-none rounded-none border-0 flex items-center justify-center bg-black'
                                : 'max-w-[330px] sm:max-w-[360px] max-h-[58dvh] sm:max-h-none mx-auto w-auto sm:w-full aspect-[9/16] rounded-2xl border border-zinc-800 shadow-lg bg-zinc-950'
                        } overflow-hidden relative`}
                    >
                        <div className={estaEmTelaCheia ? 'h-full max-w-full aspect-[9/16] relative mx-auto' : 'w-full h-full relative'}>
                        <video
                            key={dados?.videoUrl || 'video-player'}
                            id="video-lance-player"
                            src={dados?.videoUrl}
                            poster={dados?.thumbnailUrl || undefined}
                            preload="metadata"
                            onError={() => setErroVideo(true)}
                            onLoadedData={() => setErroVideo(false)}
                            className={`w-full h-full object-contain object-center ${
                                !jaTemMarcasNoVideo ? 'fox-video-no-native-fs' : ''
                            }`}
                            controls
                            controlsList={jaTemMarcasNoVideo ? 'nodownload' : 'nodownload nofullscreen'}
                            playsInline
                            webkit-playsinline="true"
                        />

                        {erroVideo && (
                            <div className="absolute inset-0 z-30 bg-zinc-950/90 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center gap-3">
                                <p className="text-xs font-bold text-white uppercase tracking-wide">
                                    Não foi possível reproduzir o vídeo
                                </p>
                                <p className="text-[11px] text-zinc-400 leading-relaxed max-w-[230px]">
                                    A conexão oscila ou o link temporário expirou. Toque abaixo para renovar.
                                </p>
                                <button
                                    type="button"
                                    disabled={renovandoPlayback}
                                    onClick={tentarRenovarPlayback}
                                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-zinc-950 font-black text-xs uppercase tracking-wider cursor-pointer active:scale-95 transition-all"
                                >
                                    {renovandoPlayback ? 'Renovando...' : 'Tentar Novamente'}
                                </button>
                            </div>
                        )}

                        {/* Logos sem fundo sobrepostas apenas no topo quando o vídeo ainda não tem marcas embutidas (legado/raw) */}
                        {!jaTemMarcasNoVideo && (
                        <>
                        <div
                            className="absolute inset-x-0 h-[10.6%] px-3 flex items-center justify-between pointer-events-none z-10"
                            style={{ top: `${topLogoPct}%` }}
                        >
                            <Image
                                src={dados?.foxLogoUrl || '/images/logo-fox-escudo.png?v=2026-shield-v3'}
                                alt="Fox Replay"
                                width={64}
                                height={64}
                                unoptimized={Boolean(
                                    dados?.foxLogoUrl &&
                                    !dados.foxLogoUrl.startsWith('/') &&
                                    !isOptimizableImageUrl(dados.foxLogoUrl)
                                )}
                                className="h-[69%] w-auto aspect-square object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.75)]"
                            />

                            <div className="h-[92%] flex items-center justify-end">
                                {dados?.logoVideoArena || dados?.logoArena ? (
                                    <Image
                                        src={dados.logoVideoArena || dados.logoArena}
                                        alt={dados.nomeArena || 'Arena'}
                                        width={136}
                                        height={64}
                                        unoptimized={!isOptimizableImageUrl(dados.logoVideoArena || dados.logoArena)}
                                        className="h-full w-auto max-w-[136px] object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.75)]"
                                    />
                                ) : (
                                    <span className="text-[10px] font-black text-white uppercase tracking-wider bg-black/65 backdrop-blur-xs px-3 py-2 rounded-xl border border-white/20 inline-block max-w-[150px] truncate">
                                        {dados?.nomeArena || 'Arena'}
                                    </span>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={alternarTelaCheia}
                            aria-label={estaEmTelaCheia ? 'Sair da tela cheia' : 'Ver em tela cheia'}
                            title={estaEmTelaCheia ? 'Sair da tela cheia' : 'Ver em tela cheia'}
                            className="absolute right-2.5 bottom-14 z-20 w-12 h-12 rounded-xl bg-black/70 hover:bg-black/90 text-white border border-white/25 flex items-center justify-center transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer shadow-md"
                        >
                            {estaEmTelaCheia ? (
                                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                                </svg>
                            ) : (
                                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                                </svg>
                            )}
                        </button>
                        </>
                        )}
                        </div>
                    </div>
                </div>

                {/* BOTÕES DE AÇÃO: DOWNLOAD & COMPARTILHAMENTO */}
                <div className="space-y-2.5">
                    {querBaixar && !exportando && !downloadConcluido && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold text-center">
                            Toque abaixo para salvar seu replay 9:16 em HD com áudio e marcas da arena.
                        </div>
                    )}

                    {/* Botão Principal de Download (Von Restorff + Fitts + Pico-e-Fim) */}
                    <div className="space-y-1.5">
                        <button
                            onClick={baixarVideo}
                            disabled={exportando}
                            className={`w-full py-3.5 px-4 text-xs sm:text-sm uppercase tracking-wider rounded-xl active:scale-[0.98] transition-all duration-200 ease-out flex items-center justify-center gap-2 min-h-[54px] cursor-pointer disabled:opacity-75 ${
                                downloadConcluido && !exportando
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-lg shadow-emerald-600/20'
                                    : 'bg-[#FF9900] hover:bg-[#E68A00] text-[#111111] font-black shadow-lg shadow-amber-500/25'
                            } ${querBaixar && !exportando && !downloadConcluido ? 'ring-2 ring-zinc-900/20' : ''}`}
                        >
                            {exportando && exportState?.status === 'processing' ? (
                                <>
                                    <span className="w-4 h-4 border-2 border-[#111111] border-t-transparent rounded-full animate-spin shrink-0" />
                                    <span>Processando Vídeo em HD...</span>
                                </>
                            ) : exportando ? (
                                <>
                                    <span className="w-4 h-4 border-2 border-[#111111] border-t-transparent rounded-full animate-spin shrink-0" />
                                    <span>Aguardando Processamento...</span>
                                </>
                            ) : downloadConcluido ? (
                                <>
                                    <IconCheck className="w-5 h-5 shrink-0" />
                                    <span>Replay salvo! Pronto para postar</span>
                                </>
                            ) : exportState?.status === 'ready' ? (
                                <>
                                    <IconDownload className="w-4 h-4 shrink-0" />
                                    <span>Baixar Replay na Galeria (HD)</span>
                                </>
                            ) : exportState?.status === 'failed' ? (
                                <>
                                    <IconDownload className="w-4 h-4 shrink-0" />
                                    <span>Falha na Exportação — Tentar Novamente</span>
                                </>
                            ) : (
                                <>
                                    <IconDownload className="w-4 h-4 shrink-0" />
                                    <span>Baixar Replay na Galeria</span>
                                </>
                            )}
                        </button>

                        {exportando && (
                            <div
                                role="progressbar"
                                aria-label="Preparando vídeo em HD"
                                className="w-full h-1.5 bg-amber-100 rounded-full overflow-hidden"
                            >
                                <div className="h-full w-1/3 bg-[#FF9900] rounded-full animate-indeterminate-bar" />
                            </div>
                        )}

                        {downloadConcluido && !exportando && (
                            <div className="p-2.5 px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between gap-2 animate-fadeIn">
                                <span>Poste nos Stories ou mande o lance para a galera do jogo!</span>
                                <button
                                    type="button"
                                    onClick={compartilharNativo}
                                    className="shrink-0 font-black text-emerald-700 hover:text-emerald-900 underline underline-offset-2 cursor-pointer py-1 px-1.5"
                                >
                                    Compartilhar
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Botões Secundários (Lei de Hick: 2 ações amplas >= 48px) */}
                    <div className="grid grid-cols-2 gap-2.5">
                        <button
                            onClick={compartilharNativo}
                            className="py-2.5 px-3 bg-white hover:bg-zinc-50 text-zinc-800 font-bold text-xs sm:text-sm rounded-xl transition-all duration-200 ease-out flex items-center justify-center gap-2 active:scale-[0.98] border border-zinc-200 shadow-xs min-h-[48px] min-w-0 cursor-pointer"
                        >
                            <IconShare className="w-4 h-4 text-zinc-600 shrink-0" />
                            <span className="truncate">Compartilhar</span>
                        </button>

                        <button
                            onClick={alternarFavorito}
                            className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 ease-out flex items-center justify-center gap-2 active:scale-[0.98] border shadow-xs min-h-[48px] min-w-0 cursor-pointer ${
                                salvoFavorito
                                    ? 'bg-zinc-900 border-zinc-900 text-white'
                                    : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50'
                            }`}
                        >
                            <IconStar filled={salvoFavorito} className={`w-4 h-4 shrink-0 ${salvoFavorito ? 'text-amber-400' : 'text-zinc-500'}`} />
                            <span className="truncate">{salvoFavorito ? 'Salvo' : 'Salvar no Perfil'}</span>
                        </button>
                    </div>
                </div>

                {/* TRANSPARÊNCIA DE PATROCINADORES DA ARENA */}
                {patrocinadoresAtivos.length > 0 && (
                    <section
                        aria-label="Patrocinadores da arena"
                        className="bg-white/90 border border-zinc-200/80 rounded-2xl p-3.5 shadow-xs space-y-2.5"
                    >
                        <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 text-center">
                            Apoio da Arena • Patrocinadores
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3.5">
                            {patrocinadoresAtivos.map((p, idx) => (
                                <div
                                    key={`${p.nome || 'patrocinador'}-${idx}`}
                                    className="flex items-center justify-center px-2.5 py-1.5 rounded-xl bg-zinc-50 border border-zinc-100 min-h-[40px]"
                                >
                                    {p.logo_url ? (
                                        <Image
                                            src={p.logo_url}
                                            alt={p.nome || 'Patrocinador da arena'}
                                            width={112}
                                            height={36}
                                            loading="lazy"
                                            unoptimized={!isOptimizableImageUrl(p.logo_url)}
                                            className="h-7 w-auto max-w-[108px] object-contain"
                                        />
                                    ) : (
                                        <span className="text-[11px] font-bold text-zinc-600 px-1 truncate max-w-[120px]">
                                            {p.nome}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* RETENÇÃO & PRIVACIDADE */}
                <div className="pt-2 text-center space-y-1.5">
                    {expiracaoFormatada && (
                        <p className="text-[10px] text-zinc-400 font-medium">
                            Disponível na nuvem até {expiracaoFormatada} (5 dias).
                        </p>
                    )}

                    <button
                        onClick={() => setModalPrivacidadeAberto(true)}
                        className="text-[11px] text-zinc-500 hover:text-zinc-800 underline font-medium py-2 px-3 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl transition-colors cursor-pointer"
                    >
                        <IconShield className="w-3.5 h-3.5 shrink-0" />
                        <span>Privacidade: Solicitar remoção deste vídeo</span>
                    </button>

                    <nav aria-label="Links legais" className="flex items-center justify-center gap-3 text-[11px] font-medium text-zinc-500 pt-1">
                        <Link href="/termos" className="hover:text-zinc-900 underline-offset-2 hover:underline transition-colors">
                            Termos de Uso
                        </Link>
                        <span className="text-zinc-300" aria-hidden="true">•</span>
                        <Link href="/privacidade" className="hover:text-zinc-900 underline-offset-2 hover:underline transition-colors">
                            Política de Privacidade
                        </Link>
                    </nav>

                    <p className="text-[9px] text-zinc-400 tracking-widest uppercase font-bold pt-2">
                        Powered by <span className="font-black text-zinc-600 tracking-normal">FOX <span className="text-amber-500">REPLAY</span></span>
                    </p>
                </div>
            </main>

            {/* MODAIS DA PÁGINA DE JOGADA */}
            <JogadaModals
                jogadaId={jogadaId}
                modalPerfilAberto={modalPerfilAberto}
                setModalPerfilAberto={setModalPerfilAberto}
                onIrParaEntrar={() => router.push(`/entrar?redirect=${encodeURIComponent(`/jogada?id=${jogadaId}`)}`)}
                modalPrivacidadeAberto={modalPrivacidadeAberto}
                setModalPrivacidadeAberto={setModalPrivacidadeAberto}
                modalDownloadAberto={false}
                statusDownload=""
                progressoDownload={0}
            />
        </div>
    );
}

// Suspense obrigatório para rotas Next.js que utilizam useSearchParams
export default function PaginaJogada() {
    return (
        <Suspense fallback={<LoadingJogada />}>
            <ConteudoJogada />
        </Suspense>
    );
}
