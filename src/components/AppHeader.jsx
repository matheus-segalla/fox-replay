'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import BrandLogo from '@/components/BrandLogo';
import { useScrolled } from '@/hooks/useScrolled';
import { supabase } from '@/lib/supabase';
import { isSuperAdmin } from '@/lib/auth';
import { getIniciais } from '@/lib/formatters';
import { clearArenaAtivaId } from '@/lib/storage';

/**
 * Cabeçalho global unificado com seletor contextual por papel:
 * - Super Admin: [NOC Admin | Painel Arenas | Meu Perfil]
 * - Gestor de Arena: [Minha Arena | Meu Perfil]
 * - Atleta: [Meu Perfil]
 * - Visitante: [Entrar]
 */
export default function AppHeader({
  theme = 'dark',
  activeRoute = 'home',
  badge = null,
  lancesFavoritosCount = 0,
  showLogout = false,
  onLogout = null,
  maxWidthClass = 'max-w-6xl',
  retractable = true,
}) {
  const router = useRouter();
  const isRetractable = retractable && activeRoute !== 'admin';
  const scrolled = useScrolled({ enterAt: 36, exitAt: 16, disabled: !isRetractable });
  const compactNav = isRetractable && scrolled;
  const [usuario, setUsuario] = useState(null);
  const [ehSuperAdmin, setEhSuperAdmin] = useState(false);
  const [ehGestor, setEhGestor] = useState(false);
  const [sessaoChecada, setSessaoChecada] = useState(false);
  const [saindo, setSaindo] = useState(false);

  useEffect(() => {
    let cancelado = false;

    async function carregarPapel(user) {
      if (!user) {
        if (!cancelado) {
          setUsuario(null);
          setEhSuperAdmin(false);
          setEhGestor(false);
          setSessaoChecada(true);
        }
        return;
      }

      const superAdmin = isSuperAdmin(user);
      let possuiArena = false;

      if (!superAdmin) {
        try {
          const { count } = await supabase
            .from('arenas')
            .select('id', { count: 'exact', head: true })
            .eq('usuario_id', user.id);
          possuiArena = (count || 0) > 0;
        } catch {}
      }

      if (!cancelado) {
        setUsuario(user);
        setEhSuperAdmin(superAdmin);
        setEhGestor(possuiArena);
        setSessaoChecada(true);
      }
    }

    supabase.auth
      .getUser()
      .then(({ data: { user } }) => carregarPapel(user || null))
      .catch(() => {
        if (!cancelado) setSessaoChecada(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      carregarPapel(session?.user || null);
    });

    return () => {
      cancelado = true;
      subscription?.unsubscribe();
    };
  }, []);

  const handleSair = async () => {
    if (saindo) return;
    setSaindo(true);
    try {
      if (onLogout) {
        await onLogout();
        return;
      }
      await supabase.auth.signOut();
      clearArenaAtivaId();
      router.push('/');
    } finally {
      setSaindo(false);
    }
  };

  const isDark = theme !== 'light';

  const pillClass = (ativo) =>
    ativo
      ? 'btn-fox-primary bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-black border border-[#F8A902] shadow-xs'
      : 'btn-fox-secondary bg-[#22242A] hover:bg-[#2D3139]/80 text-[#C4CCD8] hover:text-[#ECF0F5] border border-[#2D3139] font-bold';

  const headerElement = (
    <header
      data-theme={isDark ? 'dark' : 'dark'}
      className={
        isRetractable
          ? `fixed top-0 inset-x-0 z-50 w-full text-[#ECF0F5] pt-[env(safe-area-inset-top)] transition-all duration-200 motion-reduce:transition-none ${
              scrolled
                ? 'bg-[#0B0C0E]/75 backdrop-blur-md border-b border-white/[0.06]'
                : 'bg-[#0B0C0E]/90 border-b border-transparent'
            }`
          : 'sticky top-0 z-50 w-full border-b border-[#2D3139] bg-[#18191C]/95 text-[#ECF0F5] backdrop-blur-xl transition-colors pt-[env(safe-area-inset-top)]'
      }
    >
      <div
        className={`w-full ${maxWidthClass} mx-auto px-3.5 sm:px-6 flex justify-between items-center gap-2 sm:gap-3 transition-all duration-200 motion-reduce:transition-none ${
          isRetractable ? (scrolled ? 'h-12' : 'h-16') : 'h-14'
        }`}
      >
        {/* BRAND */}
        <Link href="/" className="flex items-center gap-2 sm:gap-2.5 select-none shrink-0 group py-1">
          <BrandLogo
            variant="wordmark"
            priority
            className={`hidden sm:block w-auto transition-all duration-200 motion-reduce:transition-none group-hover:scale-[1.02] ${
              compactNav ? 'h-6' : 'h-8 md:h-9'
            }`}
          />
          <BrandLogo
            variant="shield"
            priority
            className={`block sm:hidden transition-all duration-200 motion-reduce:transition-none group-hover:scale-[1.03] ${
              compactNav ? 'h-6 w-6' : 'h-8 w-8'
            }`}
          />
          {badge && (
            <span className="hidden sm:inline-block text-[9px] font-mono font-bold uppercase bg-[#22242A] text-[#F8A902] border border-[#2D3139] px-2 py-0.5 rounded-full">
              {badge}
            </span>
          )}
        </Link>

        {/* SELETOR CONTEXTUAL POR PAPEL */}
        <nav aria-label="Navegação principal" className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none py-1">
          {!sessaoChecada && !usuario && (
            <span
              aria-hidden="true"
              className={`${compactNav ? 'h-[34px]' : 'h-[38px]'} w-20 rounded-xl bg-[#22242A]/70 border border-[#2D3139]/60 animate-pulse`}
            />
          )}

          {!usuario && lancesFavoritosCount > 0 && activeRoute === 'home' && (
            <Link
              href="/perfil"
              className={`btn-fox-secondary text-xs font-semibold text-[#ECF0F5] bg-[#22242A] hover:bg-[#2D3139] border border-[#2D3139] px-2.5 sm:px-3 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[38px]'
              }`}
            >
              <span className="text-[#F8A902]">★</span>
              <span className="hidden sm:inline">Meus Lances</span>
              <span className="bg-[#F8A902] text-[#0B0C0E] text-[10px] font-black px-1.5 rounded-full">
                {lancesFavoritosCount}
              </span>
            </Link>
          )}

          {usuario && ehSuperAdmin && (
            <>
              <Link
                href="/admin"
                className={`text-xs px-2.5 sm:px-3 rounded-xl transition-all whitespace-nowrap flex items-center justify-center active:scale-95 cursor-pointer ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
                } ${pillClass(activeRoute === 'admin')}`}
              >
                <span className="sm:hidden">NOC</span>
                <span className="hidden sm:inline">NOC Admin</span>
              </Link>
              <Link
                href="/dashboard"
                className={`text-xs px-2.5 sm:px-3 rounded-xl transition-all whitespace-nowrap flex items-center justify-center active:scale-95 cursor-pointer ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
                } ${pillClass(activeRoute === 'dashboard')}`}
              >
                <span className="sm:hidden">Arenas</span>
                <span className="hidden sm:inline">Painel Arenas</span>
              </Link>
              <Link
                href="/perfil"
                className={`text-xs px-2.5 sm:px-3 rounded-xl transition-all whitespace-nowrap flex items-center justify-center active:scale-95 cursor-pointer ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
                } ${pillClass(activeRoute === 'perfil')}`}
              >
                <span className="sm:hidden">Perfil</span>
                <span className="hidden sm:inline">Meu Perfil</span>
              </Link>
            </>
          )}

          {usuario && !ehSuperAdmin && ehGestor && (
            <>
              <Link
                href="/dashboard"
                className={`text-xs px-2.5 sm:px-3 rounded-xl transition-all whitespace-nowrap flex items-center justify-center active:scale-95 cursor-pointer ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
                } ${pillClass(activeRoute === 'dashboard')}`}
              >
                <span className="sm:hidden">Arena</span>
                <span className="hidden sm:inline">Minha Arena</span>
              </Link>
              <Link
                href="/perfil"
                className={`text-xs px-2.5 sm:px-3 rounded-xl transition-all whitespace-nowrap flex items-center justify-center active:scale-95 cursor-pointer ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
                } ${pillClass(activeRoute === 'perfil')}`}
              >
                <span className="sm:hidden">Perfil</span>
                <span className="hidden sm:inline">Meu Perfil</span>
              </Link>
            </>
          )}

          {usuario && !ehSuperAdmin && !ehGestor && (
            <Link
              href="/perfil"
              className={`text-xs px-3 rounded-xl transition-all flex items-center gap-1.5 sm:gap-2 whitespace-nowrap active:scale-95 cursor-pointer ${
                compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
              } ${pillClass(activeRoute === 'perfil')}`}
            >
              <span className="w-5 h-5 rounded-md bg-[#F8A902]/20 text-[#F8A902] text-[10px] font-black flex items-center justify-center">
                {getIniciais(usuario.user_metadata?.nome_completo || usuario.email)}
              </span>
              <span className="sm:hidden">Perfil</span>
              <span className="hidden sm:inline">Meu Perfil</span>
            </Link>
          )}

          {sessaoChecada && !usuario && (
            <>
              <Link
                href="/para-arenas"
                className={`btn-fox-secondary hidden md:flex text-xs font-semibold px-3 rounded-xl whitespace-nowrap items-center justify-center text-[#C4CCD8] hover:text-[#ECF0F5] hover:bg-[#22242A] border border-transparent ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[38px]'
                }`}
              >
                Para Arenas
              </Link>
              <Link
                href="/entrar"
                className={`btn-fox-primary text-xs font-black px-3.5 sm:px-4 rounded-xl whitespace-nowrap flex items-center justify-center cursor-pointer bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] ${
                  compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[38px]'
                }`}
              >
                Entrar
              </Link>
            </>
          )}

          {usuario && showLogout && (
            <button
              type="button"
              disabled={saindo}
              onClick={handleSair}
              className={`btn-fox-secondary text-xs font-bold px-2.5 sm:px-3 rounded-xl border whitespace-nowrap cursor-pointer flex items-center justify-center disabled:opacity-50 border-[#2D3139] bg-[#22242A] text-[#C4CCD8] hover:text-[#F87171] hover:border-[#EF4444]/40 ${
                compactNav ? 'py-1.5 min-h-[34px]' : 'py-2 min-h-[40px]'
              }`}
            >
              {saindo ? 'Saindo...' : 'Sair'}
            </button>
          )}
        </nav>
      </div>
    </header>
  );

  if (!isRetractable) {
    return headerElement;
  }

  return (
    <>
      {headerElement}
      <div
        aria-hidden="true"
        className="h-16 shrink-0 pt-[env(safe-area-inset-top)] box-content"
      />
    </>
  );
}
