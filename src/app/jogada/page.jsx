'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { isOptimizableImageUrl } from '@/lib/validators';
import { IconDownload, IconShare } from '@/components/icons';
import BrandLogo from '@/components/BrandLogo';
import SubPageHeader from '@/components/SubPageHeader';
import ArenaAvatar from '@/components/ArenaAvatar';
import VideoBrandOverlay from '@/components/VideoBrandOverlay';
import {
    DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
    normalizeSponsors,
} from '@/lib/videoOverlayLayout';
import JogadaModals from './components/JogadaModals';
import LoadingJogada from './loading';

// Ícones SVG minimalistas padronizados com a página da Arena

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

function IconPlay({ className = "w-4 h-4" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
            <polygon points="6 4 20 12 6 20 6 4" />
        </svg>
    );
}

function IconPause({ className = "w-4 h-4" }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
    );
}

function IconVolume({ muted = false, className = "w-4 h-4" }) {
    if (muted) {
        return (
            <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
        );
    }
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
    );
}

function formatVideoTime(seconds) {
    const safe = Math.max(0, Math.floor(Number(seconds) || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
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
    const [videoLandscape, setVideoLandscape] = useState(false);
    const [renovandoPlayback, setRenovandoPlayback] = useState(false);
    const [videoPlaying, setVideoPlaying] = useState(false);
    const [videoCurrentTime, setVideoCurrentTime] = useState(0);
    const [videoDuration, setVideoDuration] = useState(0);
    const [videoMuted, setVideoMuted] = useState(false);
    const playerContainerRef = useRef(null);
    const videoRef = useRef(null);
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
                    foxLogoUrl:
                        payload.foxLogoUrl ||
                        `/brand/fox-replay-wordmark.svg?v=${DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION}`,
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
                    setVideoLandscape(false);
                    setVideoPlaying(false);
                    setVideoCurrentTime(0);
                    setVideoDuration(0);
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
            <div className="flex flex-col items-center justify-center min-h-screen bg-[#0B0C0E] text-[#ECF0F5] p-6 text-center space-y-4">
                <BrandLogo variant="shield" priority className="w-24 h-24 mx-auto" />
                <h1 className="text-lg font-black text-[#ECF0F5] uppercase tracking-wide">Lance Indisponível</h1>
                <p className="text-[#9FA8B6] text-xs max-w-xs leading-relaxed">{erro}</p>
                <button
                    onClick={() => router.push('/')}
                    className="px-5 py-2.5 bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all cursor-pointer"
                >
                    Voltar para o Início
                </button>
            </div>
        );
    }

    const dataLanceRaw = dados?.criadoEm ? new Date(dados.criadoEm) : null;
    const dataLance = dataLanceRaw && !Number.isNaN(dataLanceRaw.getTime()) ? dataLanceRaw : null;
    const dataFormatada = dataLance
        ? dataLance.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
        : null;
    const horarioFormatado = dataLance
        ? dataLance.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
        : null;
    const dataHoraBadge =
        dataFormatada && horarioFormatado ? `${dataFormatada} • ${horarioFormatado}` : horarioFormatado;

    const dataExpiracao = dataLance ? new Date(dataLance.getTime() + 5 * 24 * 60 * 60 * 1000) : null;
    const expiracaoFormatada = dataExpiracao
        ? dataExpiracao.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
        : null;

    const exportando = Boolean(
        baixando ||
        (downloadSolicitado && (exportState?.status === 'pending' || exportState?.status === 'processing'))
    );
    const jaTemMarcasNoVideo = Boolean(dados?.videoUrl?.includes('/final/'));
    const patrocinadoresAtivos = normalizeSponsors(dados?.patrocinadores);

    const alternarPlayPause = () => {
        const v = videoRef.current;
        if (!v) return;
        if (v.paused || v.ended) {
            v.play().catch(() => {});
        } else {
            v.pause();
        }
    };

    const alternarMudo = () => {
        const v = videoRef.current;
        if (!v) return;
        v.muted = !v.muted;
        setVideoMuted(v.muted);
    };

    const handleSeekVideo = (e) => {
        const v = videoRef.current;
        const nextTime = Number(e.target.value);
        if (!v || !Number.isFinite(nextTime)) return;
        v.currentTime = nextTime;
        setVideoCurrentTime(nextTime);
    };

    return (
        <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center relative overflow-x-hidden">
            {/* Grid de fundo sutil */}
            <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />

            {/* TOAST FLUTUANTE */}
            {toastMensagem && (
                <div className="fixed top-[4.5rem] left-1/2 -translate-x-1/2 z-[60] bg-[#18191C] text-[#ECF0F5] text-xs font-bold px-4 py-2.5 rounded-full shadow-xl border border-[#2D3139] animate-fadeIn safe-pt">
                    {toastMensagem}
                </div>
            )}

            {/* HEADER RETRÁTIL COM BOTÃO VOLTAR PADRONIZADO */}
            <SubPageHeader
                maxWidthClass="max-w-5xl"
                backLabel="Voltar"
                onBack={voltarParaArena}
                disabled={estaEmTelaCheia}
                hidden={estaEmTelaCheia}
            />

            <main className={`w-full max-w-5xl mx-auto px-3 sm:px-4 lg:px-6 pt-2 sm:pt-3 lg:pt-5 pb-4 relative ${telaCheiaSimulada ? 'z-[70]' : 'z-10'}`}>
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px] gap-3 lg:gap-8 items-start">
                    {/* COLUNA ESQUERDA: CABEÇALHO COMPACTO MOBILE + PLAYER LIMPO */}
                    <div className="space-y-2.5 lg:space-y-0 min-w-0">
                        {/* Cabeçalho da arena em uma única linha compacta (Mobile) */}
                        <div className="lg:hidden flex items-center justify-between gap-2.5 px-0.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <ArenaAvatar
                                    src={dados?.logoArena}
                                    name={dados?.nomeArena}
                                    size="sm"
                                />
                                <div className="min-w-0">
                                    <h1 className="text-sm font-black text-[#ECF0F5] tracking-tight uppercase truncate leading-tight">
                                        {dados?.nomeArena}
                                    </h1>
                                    <p className="text-[11px] font-semibold text-[#9FA8B6] truncate leading-tight">
                                        {dados?.nomeQuadra}{dados?.cidadeArena ? ` • ${dados.cidadeArena}` : ''}
                                    </p>
                                </div>
                            </div>

                            {dataHoraBadge && (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-[#18191C] text-[#C4CCD8] border border-[#2D3139] shrink-0">
                                    <IconClock className="w-3 h-3 text-[#8A93A2]" />
                                    <span>{dataHoraBadge}</span>
                                </span>
                            )}
                        </div>

                        {/* PLAYER LIMPO (ZERO ZOOM INDEVIDO + LOGOS SOBREPOSTAS SEM DUPLICAÇÃO) */}
                        <div
                            ref={playerContainerRef}
                            className={`${
                                telaCheiaSimulada
                                    ? 'fixed inset-0 z-[70] w-full h-dvh rounded-none border-0 flex flex-col items-center justify-center bg-[#000000] p-2 safe-pt safe-pb'
                                    : emTelaCheia
                                    ? 'w-full h-full max-w-none max-h-none rounded-none border-0 flex flex-col items-center justify-center bg-[#000000]'
                                    : `${
                                        videoLandscape
                                            ? 'w-full'
                                            : 'w-fit max-w-full mx-auto'
                                    } rounded-2xl bg-[#000000] border border-[#2D3139]/80 shadow-2xl shadow-black/60 flex flex-col`
                            } overflow-hidden relative`}
                        >
                            <div
                                className={
                                    estaEmTelaCheia
                                        ? `${
                                            videoLandscape ? 'w-full max-h-full aspect-video' : 'h-full max-w-full aspect-[9/16]'
                                          } relative mx-auto flex-1 min-h-0`
                                        : videoLandscape
                                        ? 'w-full aspect-video lg:max-h-[calc(100svh-164px)] relative'
                                        : 'h-[min(60svh,540px)] sm:h-[min(64svh,600px)] lg:h-[min(calc(100svh-164px),720px)] max-w-full aspect-[9/16] relative mx-auto'
                                }
                            >
                                <video
                                    ref={videoRef}
                                    key={dados?.videoUrl || 'video-player'}
                                    id="video-lance-player"
                                    src={dados?.videoUrl}
                                    poster={dados?.thumbnailUrl || undefined}
                                    preload="metadata"
                                    onError={() => setErroVideo(true)}
                                    onLoadedData={() => setErroVideo(false)}
                                    onLoadedMetadata={(e) => {
                                        const v = e.currentTarget;
                                        if (v.videoWidth && v.videoHeight) {
                                            setVideoLandscape(v.videoWidth > v.videoHeight);
                                        }
                                        if (Number.isFinite(v.duration)) {
                                            setVideoDuration(v.duration);
                                        }
                                        setVideoMuted(Boolean(v.muted));
                                    }}
                                    onTimeUpdate={(e) => setVideoCurrentTime(e.currentTarget.currentTime || 0)}
                                    onSeeked={(e) => setVideoCurrentTime(e.currentTarget.currentTime || 0)}
                                    onPlay={() => setVideoPlaying(true)}
                                    onPause={() => setVideoPlaying(false)}
                                    onEnded={() => setVideoPlaying(false)}
                                    onVolumeChange={(e) => setVideoMuted(Boolean(e.currentTarget.muted))}
                                    onClick={!jaTemMarcasNoVideo ? alternarPlayPause : undefined}
                                    className={`w-full h-full object-contain object-center ${
                                        !jaTemMarcasNoVideo ? 'cursor-pointer' : ''
                                    }`}
                                    controls={jaTemMarcasNoVideo}
                                    controlsList={jaTemMarcasNoVideo ? 'nodownload' : undefined}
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

                                {/* Sobreposição visual apenas quando o vídeo bruto ainda não possui marcas queimadas */}
                                {!jaTemMarcasNoVideo && (
                                    <>
                                        <VideoBrandOverlay
                                            foxLogoUrl={dados?.foxLogoUrl}
                                            arenaName={dados?.nomeArena}
                                            arenaLogoUrl={dados?.logoVideoArena || dados?.logoArena}
                                            sponsors={patrocinadoresAtivos}
                                            currentTime={videoCurrentTime}
                                            isLandscape={videoLandscape}
                                        />

                                        {!videoPlaying && !erroVideo && (
                                            <button
                                                type="button"
                                                onClick={alternarPlayPause}
                                                aria-label="Reproduzir vídeo"
                                                className="absolute inset-0 m-auto z-20 w-14 h-14 rounded-full bg-black/55 hover:bg-black/75 border border-white/25 backdrop-blur-xs text-white flex items-center justify-center transition-transform duration-150 active:scale-95 cursor-pointer shadow-xl"
                                            >
                                                <IconPlay className="w-6 h-6 translate-x-0.5" />
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* Barra de controles dedicada fora do frame do vídeo (nunca sobrepõe os patrocinadores) */}
                            {!jaTemMarcasNoVideo && (
                                <div className="w-full shrink-0 bg-[#12141A] border-t border-[#2D3139]/80 px-3 py-2 flex items-center gap-2.5 z-20">
                                    <button
                                        type="button"
                                        onClick={alternarPlayPause}
                                        aria-label={videoPlaying ? 'Pausar' : 'Reproduzir'}
                                        className="w-8 h-8 rounded-lg bg-[#1C1F26] hover:bg-[#272B35] text-[#ECF0F5] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                    >
                                        {videoPlaying ? <IconPause className="w-4 h-4" /> : <IconPlay className="w-4 h-4 translate-x-0.5" />}
                                    </button>

                                    <span className="text-[11px] font-mono text-[#C4CCD8] tabular-nums shrink-0">
                                        {formatVideoTime(videoCurrentTime)}
                                    </span>

                                    <input
                                        type="range"
                                        min={0}
                                        max={videoDuration > 0 ? videoDuration : 1}
                                        step={0.1}
                                        value={Math.min(videoCurrentTime, videoDuration > 0 ? videoDuration : 1)}
                                        onChange={handleSeekVideo}
                                        aria-label="Progresso do vídeo"
                                        className="flex-1 min-w-0 h-1.5 accent-[#F8A902] cursor-pointer"
                                    />

                                    <span className="text-[11px] font-mono text-[#8A93A2] tabular-nums shrink-0">
                                        {formatVideoTime(videoDuration)}
                                    </span>

                                    <button
                                        type="button"
                                        onClick={alternarMudo}
                                        aria-label={videoMuted ? 'Ativar áudio' : 'Silenciar'}
                                        className="w-8 h-8 rounded-lg bg-[#1C1F26] hover:bg-[#272B35] text-[#ECF0F5] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                    >
                                        <IconVolume muted={videoMuted} className="w-4 h-4" />
                                    </button>

                                    <button
                                        type="button"
                                        onClick={alternarTelaCheia}
                                        aria-label={estaEmTelaCheia ? 'Sair da tela cheia' : 'Ver em tela cheia'}
                                        title={estaEmTelaCheia ? 'Sair da tela cheia' : 'Ver em tela cheia'}
                                        className="w-8 h-8 rounded-lg bg-[#1C1F26] hover:bg-[#272B35] text-[#ECF0F5] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                                    >
                                        {estaEmTelaCheia ? (
                                            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                                            </svg>
                                        ) : (
                                            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* COLUNA DIREITA: INFORMAÇÕES DA ARENA, AÇÕES E CONFIANÇA */}
                    <aside className="lg:sticky lg:top-20 min-w-0 lg:bg-[#18191C] lg:border lg:border-[#2D3139] lg:rounded-2xl lg:p-5 lg:shadow-lg space-y-3 lg:space-y-4">
                        {/* Cabeçalho da arena (Desktop) */}
                        <div className="hidden lg:flex items-start justify-between gap-3 pb-4 border-b border-[#2D3139]">
                            <div className="flex items-center gap-3 min-w-0">
                                <ArenaAvatar
                                    src={dados?.logoArena}
                                    name={dados?.nomeArena}
                                    size="md"
                                />
                                <div className="min-w-0">
                                    <h1 className="text-base font-black text-[#ECF0F5] tracking-tight uppercase truncate">
                                        {dados?.nomeArena}
                                    </h1>
                                    <p className="text-xs font-semibold text-[#9FA8B6] truncate">
                                        {dados?.nomeQuadra}{dados?.cidadeArena ? ` • ${dados.cidadeArena}` : ''}
                                    </p>
                                </div>
                            </div>

                            {dataHoraBadge && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-[#22242A] text-[#C4CCD8] border border-[#2D3139] shrink-0">
                                    <IconClock className="w-3 h-3 text-[#8A93A2]" />
                                    <span>{dataHoraBadge}</span>
                                </span>
                            )}
                        </div>

                        {/* BOTÕES DE AÇÃO: DOWNLOAD & COMPARTILHAMENTO */}
                        <div className="space-y-2.5">
                            {querBaixar && !exportando && !downloadConcluido && (
                                <div className="p-2.5 rounded-xl bg-[#F8A902]/12 border border-[#F8A902]/35 text-[#FBBF24] text-[11px] font-semibold text-center">
                                    Toque abaixo para salvar seu replay 9:16 em HD com áudio e marcas da arena.
                                </div>
                            )}

                            {/* Botão Principal de Download */}
                            <div className="space-y-1.5">
                                <button
                                    onClick={baixarVideo}
                                    disabled={exportando}
                                    className={`btn-fox-primary w-full py-3 px-4 text-xs sm:text-sm uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 min-h-[52px] cursor-pointer disabled:opacity-75 ${
                                        downloadConcluido && !exportando
                                            ? 'bg-[#22C55E] hover:bg-[#22C55E]/90 text-[#0B0C0E] font-black shadow-lg shadow-[#22C55E]/20'
                                            : 'bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black shadow-lg shadow-[#F8A902]/25'
                                    } ${querBaixar && !exportando && !downloadConcluido ? 'ring-2 ring-[#FCDC0B]/35' : ''}`}
                                >
                                    {exportando && exportState?.status === 'processing' ? (
                                        <>
                                            <span className="w-4 h-4 border-2 border-[#0B0C0E] border-t-transparent rounded-full animate-spin shrink-0" />
                                            <span>Processando Vídeo em HD...</span>
                                        </>
                                    ) : exportando ? (
                                        <>
                                            <span className="w-4 h-4 border-2 border-[#0B0C0E] border-t-transparent rounded-full animate-spin shrink-0" />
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
                                        className="w-full h-1.5 bg-[#22242A] rounded-full overflow-hidden"
                                    >
                                        <div className="h-full w-1/3 bg-[#F8A902] rounded-full animate-indeterminate-bar" />
                                    </div>
                                )}

                                {downloadConcluido && !exportando && (
                                    <div className="p-2.5 px-3.5 rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/35 text-[#ECF0F5] text-xs font-semibold flex items-center justify-between gap-2 animate-fadeIn">
                                        <span>Poste nos Stories ou mande o lance para a galera do jogo!</span>
                                        <button
                                            type="button"
                                            onClick={compartilharNativo}
                                            className="shrink-0 font-black text-[#22C55E] hover:underline underline-offset-2 cursor-pointer py-1 px-1.5"
                                        >
                                            Compartilhar
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Botões Secundários Lado a Lado */}
                            <div className="grid grid-cols-2 gap-2.5">
                                <button
                                    onClick={compartilharNativo}
                                    className="btn-fox-secondary py-2.5 px-3 bg-[#18191C] hover:bg-[#22242A] text-[#ECF0F5] font-bold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 border border-[#2D3139] shadow-xs min-h-[46px] min-w-0 cursor-pointer"
                                >
                                    <IconShare className="w-4 h-4 text-[#C4CCD8] shrink-0" />
                                    <span className="truncate">Compartilhar</span>
                                </button>

                                <button
                                    onClick={alternarFavorito}
                                    className={`btn-fox-secondary py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border shadow-xs min-h-[46px] min-w-0 cursor-pointer ${
                                        salvoFavorito
                                            ? 'bg-[#22242A] border-[#F8A902]/50 text-[#ECF0F5]'
                                            : 'bg-[#18191C] border-[#2D3139] text-[#ECF0F5] hover:bg-[#22242A]'
                                    }`}
                                >
                                    <IconStar filled={salvoFavorito} className={`w-4 h-4 shrink-0 transition-transform duration-200 ${salvoFavorito ? 'text-[#F8A902] scale-110' : 'text-[#9FA8B6]'}`} />
                                    <span className="truncate">{salvoFavorito ? 'Salvo' : 'Salvar no Perfil'}</span>
                                </button>
                            </div>
                        </div>

                        {/* TRANSPARÊNCIA DE PATROCINADORES DA ARENA */}
                        {patrocinadoresAtivos.length > 0 && (
                            <section
                                aria-label="Patrocinadores da arena"
                                className="bg-[#18191C] lg:bg-[#22242A]/50 border border-[#2D3139] rounded-2xl p-3 shadow-xs space-y-2"
                            >
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#8A93A2] text-center">
                                    Apoio da Arena • Patrocinadores
                                </p>
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    {patrocinadoresAtivos.map((p, idx) => (
                                        <div
                                            key={`${p.nome || 'patrocinador'}-${idx}`}
                                            className="flex items-center justify-center px-2.5 py-1.5 rounded-xl bg-[#22242A] border border-[#2D3139] min-h-[38px]"
                                        >
                                            {p.logo_url ? (
                                                <Image
                                                    src={p.logo_url}
                                                    alt={p.nome || 'Patrocinador da arena'}
                                                    width={112}
                                                    height={36}
                                                    loading="lazy"
                                                    unoptimized={!isOptimizableImageUrl(p.logo_url)}
                                                    className="h-6 w-auto max-w-[96px] object-contain"
                                                />
                                            ) : (
                                                <span className="text-[11px] font-bold text-[#C4CCD8] px-1 truncate max-w-[110px]">
                                                    {p.nome}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </section>
                        )}

                        {/* BLOCO DISCRETO DE CONFIANÇA, RETENÇÃO & PRIVACIDADE */}
                        <div className="pt-2 lg:pt-3 lg:border-t lg:border-[#2D3139] text-center space-y-1.5 pb-[env(safe-area-inset-bottom)]">
                            {expiracaoFormatada && (
                                <p className="text-[11px] text-[#8A93A2] font-medium">
                                    Disponível na nuvem até {expiracaoFormatada} (5 dias).
                                </p>
                            )}

                            <button
                                onClick={() => setModalPrivacidadeAberto(true)}
                                className="text-[11px] text-[#9FA8B6] hover:text-[#ECF0F5] underline font-medium py-1.5 px-3 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl transition-colors cursor-pointer"
                            >
                                <IconShield className="w-3.5 h-3.5 shrink-0" />
                                <span>Privacidade: Solicitar remoção deste vídeo</span>
                            </button>

                            <nav aria-label="Links legais" className="flex items-center justify-center gap-3 text-[11px] font-medium text-[#9FA8B6] pt-0.5">
                                <Link href="/termos" className="hover:text-[#ECF0F5] underline-offset-2 hover:underline transition-colors">
                                    Termos de Uso
                                </Link>
                                <span className="text-[#2D3139]" aria-hidden="true">•</span>
                                <Link href="/privacidade" className="hover:text-[#ECF0F5] underline-offset-2 hover:underline transition-colors">
                                    Política de Privacidade
                                </Link>
                            </nav>

                            <div className="flex items-center justify-center gap-2 pt-1.5">
                                <span className="text-[9px] text-[#8A93A2] tracking-widest uppercase font-bold">
                                    Powered by
                                </span>
                                <BrandLogo variant="wordmark" className="h-4 w-auto" />
                            </div>
                        </div>
                    </aside>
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
