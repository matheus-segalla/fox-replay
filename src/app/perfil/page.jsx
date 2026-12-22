'use client';

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import { isSuperAdmin } from '../../lib/auth';
import { fetchComToken } from '../../lib/apiClient';
import { MIN_PASSWORD_LENGTH, validarNovaSenha } from '../../lib/validators';
import AppHeader from '@/components/AppHeader';
import BrandLogo from '@/components/BrandLogo';
import ReplayThumbnail from '@/components/ReplayThumbnail';
import CustomSelect from '@/components/CustomSelect';

const IconStar = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
  </svg>
);

const IconDownload = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
  </svg>
);

const IconShare = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
  </svg>
);

const IconCalendar = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);

const IconClock = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <circle cx="12" cy="12" r="9" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 3" />
  </svg>
);

const IconTrash = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </svg>
);

const IconArrowRight = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
  </svg>
);

const IconShield = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

const IconPlay = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor">
    <polygon points="6 3 20 12 6 21 6 3" />
  </svg>
);

const IconLock = ({ className = 'w-3.5 h-3.5' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M7 11V7a5 5 0 0110 0v4" />
  </svg>
);

const ESPORTES = [
  'Beach Tennis',
  'Futevôlei',
  'Padel',
  'Tênis',
  'Vôlei de Praia',
  'Futebol Society',
  'Outro',
];

function getIniciais(nome) {
  if (!nome) return 'AT';
  const partes = nome.trim().split(/\s+/);
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

function ConteudoPerfilPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const acaoUrl = searchParams.get('acao');

  const [usuario, setUsuario] = useState(null);
  const [papelUsuario, setPapelUsuario] = useState('atleta'); // 'super_admin' | 'gestor' | 'atleta'
  const [carregando, setCarregando] = useState(true);
  const [lances, setLances] = useState([]);
  const [toast, setToast] = useState(null);

  // Filtros da galeria do atleta
  const [buscaTexto, setBuscaTexto] = useState('');
  const [filtroArena, setFiltroArena] = useState('todas');

  // Modal de edição do perfil
  const [modalEditarAberto, setModalEditarAberto] = useState(false);
  const [editNome, setEditNome] = useState('');
  const [editEsporte, setEditEsporte] = useState('Beach Tennis');
  const [salvandoPerfil, setSalvandoPerfil] = useState(false);
  const [erroPerfil, setErroPerfil] = useState('');

  // Modal dedicado de segurança / alteração de senha
  const [modalSenhaAberto, setModalSenhaAberto] = useState(false);
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [salvandoSenha, setSalvandoSenha] = useState(false);
  const [erroSenha, setErroSenha] = useState('');
  const abriuPorUrlRef = useRef(false);

  const toastTimerRef = useRef(null);

  const exibirToast = (msg) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!modalEditarAberto && !modalSenhaAberto) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setModalEditarAberto(false);
        setModalSenhaAberto(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalEditarAberto, modalSenhaAberto]);

  // Abre modal de senha automaticamente quando acessado via /perfil?acao=senha
  useEffect(() => {
    if (acaoUrl === 'senha' && usuario && !abriuPorUrlRef.current) {
      abriuPorUrlRef.current = true;
      setErroSenha('');
      setModalSenhaAberto(true);
    }
  }, [acaoUrl, usuario]);

  // Carrega usuário autenticado e lances salvos
  useEffect(() => {
    async function carregarDados() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          setUsuario(user);
          setEditNome(user.user_metadata?.nome_completo || '');
          setEditEsporte(user.user_metadata?.esporte_favorito || 'Beach Tennis');

          if (isSuperAdmin(user)) {
            setPapelUsuario('super_admin');
          } else {
            try {
              const { count } = await supabase
                .from('arenas')
                .select('id', { count: 'exact', head: true })
                .eq('usuario_id', user.id);
              setPapelUsuario((count || 0) > 0 ? 'gestor' : 'atleta');
            } catch {
              setPapelUsuario('atleta');
            }
          }
        }

        const lancesLocais = JSON.parse(localStorage.getItem('fox_lances_salvos') || '[]');
        setLances(Array.isArray(lancesLocais) ? lancesLocais : []);

        if (user) {
          try {
            const { data: favRows } = await supabase
              .from('favoritos')
              .select('replay_id')
              .eq('usuario_id', user.id);

            const replayIds = (favRows || []).map((f) => f.replay_id).filter(Boolean);

            if (replayIds.length > 0) {
              const { data: publicReplays } = await supabase
                .from('public_replays')
                .select('id, thumbnail_url, criado_em, quadra_nome, arena_nome')
                .in('id', replayIds);

              if (publicReplays && publicReplays.length > 0) {
                const formatados = publicReplays.map((r) => ({
                  id: r.id,
                  thumbnailUrl: r.thumbnail_url || null,
                  criadoEm: r.criado_em,
                  nomeQuadra: r.quadra_nome || 'Quadra',
                  nomeArena: r.arena_nome || 'Arena Parceira',
                }));

                const mapa = new Map();
                [...formatados, ...(Array.isArray(lancesLocais) ? lancesLocais : [])].forEach(
                  (item) => {
                    if (item?.id && !mapa.has(item.id)) {
                      mapa.set(item.id, item);
                    }
                  }
                );
                setLances(Array.from(mapa.values()));
              }
            }
          } catch {}
        }
      } catch (err) {
        console.error('Erro ao carregar perfil:', err);
      } finally {
        setCarregando(false);
      }
    }

    carregarDados();
  }, []);

  // Lista única de arenas dos lances salvos
  const arenasDosLances = useMemo(() => {
    const unicas = new Set();
    lances.forEach((l) => {
      if (l.nomeArena) unicas.add(l.nomeArena);
    });
    return Array.from(unicas).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [lances]);

  const lancesFiltrados = useMemo(() => {
    const termo = buscaTexto.trim().toLowerCase();
    return lances.filter((l) => {
      if (filtroArena !== 'todas' && l.nomeArena !== filtroArena) return false;
      if (!termo) return true;
      return (
        (l.nomeArena || '').toLowerCase().includes(termo) ||
        (l.nomeQuadra || '').toLowerCase().includes(termo)
      );
    });
  }, [lances, filtroArena, buscaTexto]);

  const handleSalvarPerfil = async (e) => {
    e.preventDefault();
    if (!usuario) return;
    setErroPerfil('');

    if (!editNome.trim()) {
      setErroPerfil('Informe seu nome completo.');
      return;
    }

    setSalvandoPerfil(true);
    try {
      const metadadosAtualizados = {
        ...usuario.user_metadata,
        nome_completo: editNome.trim(),
        ...(papelUsuario === 'atleta' ? { esporte_favorito: editEsporte } : {}),
      };

      const { data, error } = await supabase.auth.updateUser({
        data: metadadosAtualizados,
      });
      if (error) throw error;

      if (data?.user) {
        setUsuario(data.user);
      }
      setModalEditarAberto(false);
      exibirToast('Perfil atualizado com sucesso!');
    } catch (err) {
      setErroPerfil(err.message || 'Não foi possível atualizar seu perfil agora.');
    } finally {
      setSalvandoPerfil(false);
    }
  };

  const handleAlterarSenha = async (e) => {
    e.preventDefault();
    if (!usuario) return;
    setErroSenha('');

    if (!senhaAtual) {
      setErroSenha('Informe sua senha atual para confirmar a alteração.');
      return;
    }

    const validacaoSenha = validarNovaSenha(novaSenha);
    if (!validacaoSenha.valido) {
      setErroSenha(validacaoSenha.erro);
      return;
    }

    if (novaSenha !== confirmarSenha) {
      setErroSenha('As senhas digitadas não conferem.');
      return;
    }

    if (novaSenha === senhaAtual) {
      setErroSenha('A nova senha deve ser diferente da senha atual.');
      return;
    }

    setSalvandoSenha(true);
    try {
      await fetchComToken('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senhaAtual, novaSenha }),
      });

      setSenhaAtual('');
      setNovaSenha('');
      setConfirmarSenha('');
      setModalSenhaAberto(false);
      exibirToast('Senha alterada com sucesso!');
    } catch (err) {
      setErroSenha(err.message || 'Não foi possível alterar sua senha agora.');
    } finally {
      setSalvandoSenha(false);
    }
  };

  const removerLance = async (lanceId) => {
    const atualizados = lances.filter((l) => l.id !== lanceId);
    setLances(atualizados);
    try {
      localStorage.setItem('fox_lances_salvos', JSON.stringify(atualizados));
      if (usuario) {
        await supabase
          .from('favoritos')
          .delete()
          .eq('usuario_id', usuario.id)
          .eq('replay_id', lanceId);
      }
      exibirToast('Lance removido dos seus salvos.');
    } catch (e) {
      console.error(e);
    }
  };

  // Todos os downloads passam pelo fluxo 9:16 com marca da arena e 4 patrocinadores
  const abrirDownloadComMarcas = (lanceId) => {
    router.push(`/jogada?id=${lanceId}&baixar=1`);
  };

  const compartilharLance = (lanceId) => {
    const url = `${window.location.origin}/jogada?id=${lanceId}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url);
      exibirToast('Link copiado para a área de transferência!');
    } else {
      exibirToast(url);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    try {
      localStorage.removeItem('fox_arena_id');
    } catch {}
    router.push('/');
  };

  const nomeExibicao =
    usuario?.user_metadata?.nome_completo ||
    (usuario?.email ? usuario.email.split('@')[0] : 'Atleta Convidado');
  const esporteExibicao = usuario?.user_metadata?.esporte_favorito || 'Beach Tennis';

  const papelBadge =
    papelUsuario === 'super_admin'
      ? {
          label: 'Super Admin / NOC',
          className: 'bg-[#22242A] text-[#F8A902] border-[#2D3139]',
        }
      : papelUsuario === 'gestor'
      ? {
          label: 'Gestor de Arena',
          className: 'bg-[#22C55E]/12 text-[#22C55E] border-[#22C55E]/30',
        }
      : {
          label: 'Atleta',
          className: 'bg-[#F8A902]/12 text-[#F8A902] border-[#F8A902]/30',
        };

  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans flex flex-col justify-between relative selection:bg-[#F8A902] selection:text-[#0B0C0E] safe-pb">
      <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />
      <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-[600px] h-[340px] bg-[#F8A902]/10 rounded-full blur-[140px] pointer-events-none" />

      {/* CABEÇALHO GLOBAL CONTEXTUAL */}
      <AppHeader
        theme="dark"
        activeRoute="perfil"
        showLogout={Boolean(usuario)}
        onLogout={handleLogout}
      />

      {/* TOAST FLUTUANTE */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-[#18191C] text-[#ECF0F5] text-xs font-medium px-4 py-2.5 rounded-full shadow-xl animate-fadeIn flex items-center gap-2 border border-[#2D3139]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#F8A902]" />
          <span>{toast}</span>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL */}
      <main className="w-full max-w-5xl mx-auto px-5 py-8 md:py-12 z-10 flex-1 space-y-8">
        {/* CARD DO ATLETA */}
        <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[#22242A] text-[#F8A902] flex items-center justify-center text-xl font-black tracking-wider border border-[#2D3139] shadow-sm shrink-0">
              {getIniciais(nomeExibicao)}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black text-[#ECF0F5] uppercase">
                  {nomeExibicao}
                </h1>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider border px-2 py-0.5 rounded-full ${papelBadge.className}`}
                >
                  {papelBadge.label}
                </span>
              </div>
              <p className="text-xs text-[#9FA8B6] font-medium">
                {usuario?.email || 'Navegação local neste aparelho'}
                {papelUsuario === 'atleta' ? ` • ${esporteExibicao}` : ''}
              </p>
              {usuario && (
                <div className="flex items-center gap-2 flex-wrap pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setErroPerfil('');
                      setModalEditarAberto(true);
                    }}
                    className="text-[11px] font-bold text-[#ECF0F5] bg-[#22242A] hover:bg-[#2D3139] border border-[#2D3139] px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                  >
                    Editar perfil
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErroSenha('');
                      setSenhaAtual('');
                      setNovaSenha('');
                      setConfirmarSenha('');
                      setModalSenhaAberto(true);
                    }}
                    className="text-[11px] font-bold text-[#FBBF24] bg-[#F8A902]/12 hover:bg-[#F8A902]/20 border border-[#F8A902]/30 px-3 py-1.5 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <IconLock className="w-3 h-3" />
                    <span>Alterar senha</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-5 sm:border-l sm:border-[#2D3139] sm:pl-6 w-full sm:w-auto justify-between sm:justify-start">
            <div className="text-left">
              <span className="text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider block">
                Lances Salvos
              </span>
              <span className="text-2xl font-black text-[#ECF0F5]">{lances.length}</span>
            </div>
            <div className="text-left">
              <span className="text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider block">
                Retenção
              </span>
              <span className="text-xs font-bold text-[#22C55E] flex items-center gap-1">
                <IconShield className="w-3.5 h-3.5 text-[#22C55E]" />
                <span>{usuario ? 'Permanente' : 'Local (5 dias)'}</span>
              </span>
            </div>
          </div>
        </div>

        {/* ALERTA SE VISITANTE */}
        {!usuario && (
          <div className="bg-[#18191C] border border-[#F8A902]/40 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[#ECF0F5]">
            <div className="space-y-0.5">
              <h4 className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5 text-[#FBBF24]">
                <IconStar className="w-3.5 h-3.5 fill-[#F8A902] text-[#F8A902]" />
                <span>Proteja seus lances para sempre</span>
              </h4>
              <p className="text-[11px] text-[#C4CCD8] font-normal">
                Você está navegando como visitante. Crie sua conta gratuita em 30 segundos para manter seus favoritos salvos permanentemente.
              </p>
            </div>
            <Link
              href="/entrar"
              className="text-xs font-extrabold bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] px-3.5 py-2 rounded-xl transition-all shadow-xs shrink-0"
            >
              Criar Conta Gratuita
            </Link>
          </div>
        )}

        {/* GALERIA DE LANCES + FILTROS */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-black text-[#ECF0F5] uppercase tracking-tight">
                Minha Galeria de Lances
              </h2>
              <p className="text-xs text-[#9FA8B6]">
                Seus melhores momentos gravados nas quadras parceiras Fox Replay.
              </p>
            </div>

            {lances.length > 0 && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  value={buscaTexto}
                  onChange={(e) => setBuscaTexto(e.target.value)}
                  placeholder="Filtrar por arena ou quadra..."
                  aria-label="Filtrar lances salvos"
                  className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[#18191C] border border-[#2D3139] text-xs text-[#ECF0F5] placeholder-[#8A93A2] focus:outline-none focus:border-[#F8A902] shadow-xs min-h-[38px]"
                />
                {arenasDosLances.length > 1 && (
                  <CustomSelect
                    theme="dark"
                    value={filtroArena}
                    onChange={(val) => setFiltroArena(val)}
                    ariaLabel="Filtrar por arena"
                    className="w-full sm:w-48"
                    buttonClassName="bg-[#18191C] min-h-[38px]"
                    options={[
                      { value: 'todas', label: 'Todas as arenas' },
                      ...arenasDosLances.map((nome) => ({ value: nome, label: nome })),
                    ]}
                  />
                )}
              </div>
            )}
          </div>

          {carregando ? (
            <div className="p-12 text-center text-xs text-[#9FA8B6] font-medium animate-pulse">
              Carregando seus lances...
            </div>
          ) : lances.length === 0 ? (
            <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-12 text-center space-y-4 shadow-xs">
              <BrandLogo variant="shield" className="w-20 h-20 mx-auto opacity-85" />
              <div className="space-y-1 max-w-sm mx-auto">
                <h3 className="text-sm font-bold text-[#ECF0F5] uppercase">Nenhum lance salvo ainda</h3>
                <p className="text-xs text-[#9FA8B6] font-normal">
                  Quando jogar em uma arena com totem Fox Replay, aperte o botão na quadra e salve o replay aqui no seu perfil.
                </p>
              </div>
              <Link
                href="/"
                className="text-xs font-extrabold bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] px-4 py-2.5 rounded-xl transition-all shadow-xs inline-flex items-center gap-1.5"
              >
                <span>Buscar uma Arena</span>
                <IconArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : lancesFiltrados.length === 0 ? (
            <div className="bg-[#18191C] border border-[#2D3139] rounded-2xl p-8 text-center space-y-2">
              <p className="text-xs text-[#9FA8B6]">Nenhum lance salvo corresponde ao filtro selecionado.</p>
              <button
                type="button"
                onClick={() => {
                  setBuscaTexto('');
                  setFiltroArena('todas');
                }}
                className="text-xs font-bold text-[#F8A902] hover:underline cursor-pointer"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {lancesFiltrados.map((lance) => {
                const dataObj = lance.criadoEm ? new Date(lance.criadoEm) : null;
                const dia = dataObj ? dataObj.toLocaleDateString('pt-BR') : '';
                const hora = dataObj
                  ? dataObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                  : '';

                return (
                  <div
                    key={lance.id}
                    className="bg-[#18191C] border border-[#2D3139] hover:border-[#F8A902]/50 rounded-2xl overflow-hidden shadow-xs transition-all flex flex-col justify-between group"
                  >
                    {/* THUMBNAIL LEVE -> ABRE PLAYER 9:16 */}
                    <Link
                      href={`/jogada?id=${lance.id}`}
                      className="relative bg-[#000000] aspect-video flex items-center justify-center overflow-hidden block"
                    >
                      <ReplayThumbnail
                        thumbnailUrl={lance.thumbnailUrl}
                        videoUrl={lance.videoUrl}
                        alt={`Lance em ${lance.nomeArena || 'Arena'}`}
                      />
                      <div className="absolute inset-0 bg-black/25 flex items-center justify-center group-hover:bg-black/10 transition-colors pointer-events-none">
                        <div className="w-11 h-11 rounded-full bg-[#F8A902] text-[#0B0C0E] flex items-center justify-center pl-0.5 shadow-lg group-hover:scale-110 transition-transform">
                          <IconPlay className="w-4 h-4" />
                        </div>
                      </div>
                    </Link>

                    {/* INFORMAÇÕES DO LANCE */}
                    <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase text-[#F8A902] bg-[#F8A902]/12 px-2 py-0.5 rounded-full border border-[#F8A902]/30">
                            {lance.nomeQuadra || 'Quadra'}
                          </span>
                          <span className="text-[10px] font-bold uppercase text-[#22C55E] bg-[#22C55E]/12 border border-[#22C55E]/30 px-2 py-0.5 rounded-full">
                            {usuario ? 'Permanente' : 'Salvo'}
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-[#ECF0F5] uppercase">
                          {lance.nomeArena || 'Complexo Esportivo'}
                        </h3>
                        <div className="flex items-center gap-2 text-[11px] text-[#9FA8B6] font-medium">
                          {dia && (
                            <span className="flex items-center gap-1">
                              <IconCalendar className="w-3 h-3 text-[#8A93A2]" />
                              {dia}
                            </span>
                          )}
                          {hora && (
                            <span className="flex items-center gap-1">
                              <IconClock className="w-3 h-3 text-[#8A93A2]" />
                              {hora}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* BOTÕES DE AÇÃO */}
                      <div className="pt-2 border-t border-[#2D3139] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => abrirDownloadComMarcas(lance.id)}
                            className="text-xs font-extrabold bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] px-3.5 py-2 rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer min-h-[40px] active:scale-95"
                            title="Baixar vídeo 9:16 com marca da arena e patrocinadores"
                          >
                            <IconDownload className="w-3.5 h-3.5" />
                            <span>Baixar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => compartilharLance(lance.id)}
                            className="text-xs font-semibold text-[#C4CCD8] hover:text-[#ECF0F5] bg-[#22242A] hover:bg-[#2D3139] border border-[#2D3139] px-3 py-2 rounded-xl transition-all cursor-pointer min-h-[40px] active:scale-95 flex items-center justify-center"
                            aria-label="Copiar link do lance"
                            title="Copiar link"
                          >
                            <IconShare className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => removerLance(lance.id)}
                          className="text-[#9FA8B6] hover:text-[#F87171] p-2 rounded-xl transition-colors cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center active:scale-95"
                          aria-label="Remover dos salvos"
                          title="Remover dos salvos"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* MODAL DE EDIÇÃO DE PERFIL */}
      {modalEditarAberto && usuario && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setModalEditarAberto(false)}
        >
          <div
            className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-[#2D3139] pb-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-[#ECF0F5]">
                Editar Perfil
              </h3>
              <button
                type="button"
                onClick={() => setModalEditarAberto(false)}
                aria-label="Fechar modal"
                className="text-[#9FA8B6] hover:text-[#ECF0F5] w-9 h-9 rounded-xl bg-[#22242A] border border-[#2D3139] flex items-center justify-center text-xs active:scale-95 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {erroPerfil && (
              <div className="p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#F87171] text-xs font-medium">
                {erroPerfil}
              </div>
            )}

            <form onSubmit={handleSalvarPerfil} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#8A93A2] mb-1 tracking-wider">
                  Nome Completo
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={editNome}
                  onChange={(e) => setEditNome(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-xs font-medium text-[#ECF0F5] focus:outline-none focus:border-[#F8A902]"
                />
              </div>

              {papelUsuario === 'atleta' && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#8A93A2] mb-1 tracking-wider">
                    Esporte Principal
                  </label>
                  <CustomSelect
                    theme="dark"
                    value={editEsporte}
                    onChange={(val) => setEditEsporte(val)}
                    ariaLabel="Esporte Principal"
                    options={ESPORTES.map((esp) => ({ value: esp, label: esp }))}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={salvandoPerfil}
                className="w-full py-3.5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black text-xs uppercase tracking-wider transition-all shadow-sm disabled:opacity-50 min-h-[44px] cursor-pointer active:scale-95"
              >
                {salvandoPerfil ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DEDICADO DE SEGURANÇA / ALTERAR SENHA */}
      {modalSenhaAberto && usuario && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setModalSenhaAberto(false)}
        >
          <div
            className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-[#2D3139] pb-3">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-[#ECF0F5]">
                  Alterar Senha
                </h3>
                <p className="text-[11px] text-[#9FA8B6] font-medium">{usuario.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalSenhaAberto(false)}
                aria-label="Fechar modal"
                className="text-[#9FA8B6] hover:text-[#ECF0F5] w-9 h-9 rounded-xl bg-[#22242A] border border-[#2D3139] flex items-center justify-center text-xs active:scale-95 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {erroSenha && (
              <div className="p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#F87171] text-xs font-medium">
                {erroSenha}
              </div>
            )}

            <form onSubmit={handleAlterarSenha} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#8A93A2] mb-1 tracking-wider">
                  Senha Atual
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={senhaAtual}
                  onChange={(e) => setSenhaAtual(e.target.value)}
                  placeholder="Digite sua senha atual"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-xs font-medium text-[#ECF0F5] placeholder:text-[#8A93A2] focus:outline-none focus:border-[#F8A902]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#8A93A2] mb-1 tracking-wider">
                  Nova Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  value={novaSenha}
                  onChange={(e) => setNovaSenha(e.target.value)}
                  placeholder={`Mínimo ${MIN_PASSWORD_LENGTH} caracteres`}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-xs font-medium text-[#ECF0F5] placeholder:text-[#8A93A2] focus:outline-none focus:border-[#F8A902]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#8A93A2] mb-1 tracking-wider">
                  Confirmar Nova Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  value={confirmarSenha}
                  onChange={(e) => setConfirmarSenha(e.target.value)}
                  placeholder="Repita a nova senha"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-xs font-medium text-[#ECF0F5] placeholder:text-[#8A93A2] focus:outline-none focus:border-[#F8A902]"
                />
              </div>

              <button
                type="submit"
                disabled={salvandoSenha}
                className="w-full py-3.5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black text-xs uppercase tracking-wider transition-all shadow-sm disabled:opacity-50 min-h-[44px] cursor-pointer active:scale-95"
              >
                {salvandoSenha ? 'Atualizando Senha...' : 'Confirmar Nova Senha'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* FOOTER */}
      <footer className="w-full border-t border-[#2D3139] py-6 text-center z-10 bg-[#18191C]/95 space-y-2">
        <BrandLogo variant="wordmark" className="h-6 w-auto mx-auto" />
        <p className="text-[11px] text-[#8A93A2] tracking-wider uppercase font-semibold">
          © {new Date().getFullYear()} FOX REPLAY • TECNOLOGIA DE MONITORAMENTO ESPORTIVO
        </p>
      </footer>
    </div>
  );
}

export default function PerfilPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-[#0B0C0E] flex items-center justify-center text-xs text-[#9FA8B6]">
          Carregando perfil...
        </div>
      }
    >
      <ConteudoPerfilPage />
    </Suspense>
  );
}
