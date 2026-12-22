'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { getIniciais } from '@/lib/formatters';
import { getUltimaArena, setUltimaArena as salvarUltimaArenaLocal, getLancesSalvos } from '@/lib/storage';
import AppHeader from '@/components/AppHeader';
import CustomSelect from '@/components/CustomSelect';
import { IconMapPin, IconArrowRight, IconX } from '@/components/icons';
import LandingBackground from './landing/LandingBackground';
import HeroSection from './landing/HeroSection';
import HowItWorksSection from './landing/HowItWorksSection';
import ExperienceSection from './landing/ExperienceSection';
import BenefitsSection from './landing/BenefitsSection';
import FinalCtaSection from './landing/FinalCtaSection';
import LandingFooter from './landing/LandingFooter';

export default function HomeClient({ arenasIniciais = [] }) {
  const router = useRouter();
  const searchInputRef = useRef(null);
  const [modalAberto, setModalAberto] = useState(false);

  const [todasArenas, setTodasArenas] = useState(arenasIniciais);
  const [termoBusca, setTermoBusca] = useState('');
  const [ultimaArena, setUltimaArena] = useState(null);
  const [lancesFavoritosCount, setLancesFavoritosCount] = useState(0);
  const [cidadeSelecionada, setCidadeSelecionada] = useState('');
  const [entrandoArenaId, setEntrandoArenaId] = useState(null);

  // Fecha modal de cidades com Escape e bloqueia scroll de fundo
  useEffect(() => {
    if (!modalAberto) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setModalAberto(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalAberto]);

  // Carrega última arena e contagem de favoritos locais (após hidratação)
  useEffect(() => {
    let cancelado = false;
    const timer = setTimeout(() => {
      if (cancelado) return;
      const salvo = getUltimaArena();
      if (salvo) setUltimaArena(salvo);
      setLancesFavoritosCount(getLancesSalvos().length);
    }, 0);
    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, []);

  // Fallback cliente apenas se SSR não trouxe arenas
  useEffect(() => {
    if (arenasIniciais.length > 0) return;
    let cancelado = false;
    async function carregarArenas() {
      try {
        let { data, error } = await supabase
          .from('public_arenas')
          .select('id, nome, cidade, estado, slug')
          .order('nome', { ascending: true });

        if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
          const fallback = await supabase
            .from('arenas')
            .select('id, nome, cidade, estado, slug')
            .eq('ativa', true)
            .order('nome', { ascending: true });
          data = fallback.data;
          error = fallback.error;
        }

        if (error) throw error;
        if (!cancelado && data) {
          setTodasArenas(data);
        }
      } catch (err) {
        console.warn('Erro ao carregar arenas:', err);
      }
    }
    carregarArenas();
    return () => {
      cancelado = true;
    };
  }, [arenasIniciais.length]);

  // Deriva cidades únicas e arenas por cidade em memória
  const cidadesDisponiveis = useMemo(() => {
    const cidadesUnicas = [];
    const mapa = new Set();
    for (const item of todasArenas) {
      if (!item.cidade || !item.estado) continue;
      const chave = `${item.cidade.trim().toLowerCase()}-${item.estado.trim().toLowerCase()}`;
      if (!mapa.has(chave)) {
        mapa.add(chave);
        cidadesUnicas.push({ cidade: item.cidade.trim(), estado: item.estado.trim() });
      }
    }
    return cidadesUnicas.sort((a, b) => a.cidade.localeCompare(b.cidade, 'pt-BR'));
  }, [todasArenas]);

  const arenasDaCidade = useMemo(() => {
    if (!cidadeSelecionada) return [];
    const alvo = cidadeSelecionada.trim().toLowerCase();
    return todasArenas.filter((a) => (a.cidade || '').trim().toLowerCase() === alvo);
  }, [todasArenas, cidadeSelecionada]);

  const arenasFiltradas = useMemo(() => {
    const termo = termoBusca.toLowerCase().trim();
    if (!termo) return [];
    return todasArenas.filter((arena) => {
      const nomeMatch = arena.nome?.toLowerCase().includes(termo);
      const cidadeMatch = arena.cidade?.toLowerCase().includes(termo);
      return nomeMatch || cidadeMatch;
    });
  }, [todasArenas, termoBusca]);

  const acessarArena = (arena) => {
    setEntrandoArenaId(arena.id);
    salvarUltimaArenaLocal(arena);
    router.push(`/arena/${arena.id}`);
  };

  const focarBuscaArena = () => {
    const el = searchInputRef.current;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => el.focus(), 260);
    } else {
      setModalAberto(true);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans selection:bg-[#F8A902] selection:text-[#0B0C0E] relative flex flex-col justify-between overflow-x-hidden safe-pb">
      {/* SISTEMA DECORATIVO DE FUNDO CSS + SVG */}
      <LandingBackground />

      {/* HEADER MINIMALISTA E CONTEXTUAL */}
      <AppHeader
        theme="dark"
        activeRoute="home"
        lancesFavoritosCount={lancesFavoritosCount}
      />

      {/* CONTEÚDO PRINCIPAL */}
      <main className="flex-1">
        <HeroSection
          termoBusca={termoBusca}
          setTermoBusca={setTermoBusca}
          arenasFiltradas={arenasFiltradas}
          ultimaArena={ultimaArena}
          acessarArena={acessarArena}
          entrandoArenaId={entrandoArenaId}
          abrirModalCidades={() => setModalAberto(true)}
          searchInputRef={searchInputRef}
          onEncontrarArenaClick={focarBuscaArena}
        />

        <HowItWorksSection />

        <ExperienceSection />

        <BenefitsSection />

        <FinalCtaSection onEncontrarArenaClick={focarBuscaArena} />
      </main>

      {/* RODAPÉ MINIMALISTA */}
      <LandingFooter />

      {/* MODAL DE SELEÇÃO POR CIDADE */}
      {modalAberto && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 animate-backdrop-enter safe-pb"
          onClick={() => setModalAberto(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-arenas-titulo"
            className="animate-modal-enter bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 w-full max-w-[420px] max-h-[85dvh] overflow-y-auto overscroll-contain space-y-5 relative shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-2">
                <IconMapPin className="w-4 h-4 text-[#F8A902]" />
                <h3
                  id="modal-arenas-titulo"
                  className="font-bold text-xs uppercase tracking-wider text-[#ECF0F5]"
                >
                  Selecionar Complexo Esportivo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalAberto(false)}
                aria-label="Fechar modal"
                className="text-[#9FA8B6] hover:text-[#ECF0F5] transition-colors bg-[#22242A] border border-[#2D3139] w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer active:scale-95"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                  1. Cidade
                </label>
                <CustomSelect
                  theme="dark"
                  value={cidadeSelecionada}
                  onChange={(val) => setCidadeSelecionada(val)}
                  placeholder="Selecione o município..."
                  ariaLabel="Selecionar cidade"
                  options={cidadesDisponiveis.map((c) => ({
                    value: c.cidade,
                    label: `${c.cidade} (${c.estado.toUpperCase()})`,
                  }))}
                />
              </div>

              {cidadeSelecionada && (
                <div className="space-y-1.5 animate-fadeIn">
                  <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                    2. Arenas Parceiras
                  </label>

                  {arenasDaCidade.length === 0 ? (
                    <p className="text-[11px] text-[#9FA8B6] font-medium px-1 py-2">
                      Nenhum complexo ativo nesta área.
                    </p>
                  ) : (
                    <div className="bg-[#0B0C0E] border border-[#2D3139] rounded-xl max-h-[200px] overflow-y-auto divide-y divide-[#2D3139]/70">
                      {arenasDaCidade.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setModalAberto(false);
                            acessarArena(item);
                          }}
                          className="w-full px-4 py-3 text-xs text-[#ECF0F5] font-bold hover:bg-[#22242A] hover:text-[#FBBF24] cursor-pointer transition-colors flex items-center justify-between group text-left"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 h-6 rounded-md bg-[#22242A] text-[#F8A902] text-[10px] font-black flex items-center justify-center border border-[#2D3139]">
                              {getIniciais(item.nome)}
                            </span>
                            <span>{item.nome}</span>
                          </div>
                          <span className="text-[#9FA8B6] group-hover:text-[#FBBF24] text-[11px] font-medium transition-colors flex items-center gap-1">
                            <span>Entrar</span>
                            <IconArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
