'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import BrandLogo from '@/components/BrandLogo';
import { supabase } from '../../lib/supabase';
import { isSuperAdmin, sanitizarRedirect } from '../../lib/auth';
import { MIN_PASSWORD_LENGTH, validarNovaSenha } from '../../lib/validators';
import CustomSelect from '@/components/CustomSelect';

const IconMail = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const IconLock = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M7 11V7a5 5 0 0110 0v4" />
  </svg>
);

const IconUser = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);

const IconArrowRight = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
  </svg>
);

const IconArrowLeft = ({ className = 'w-4 h-4' }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
  </svg>
);

function FormularioEntrarUnificado() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const motivo = searchParams.get('motivo');

  const [modo, setModo] = useState('login'); // 'login' | 'cadastro' | 'recuperar'
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [esporte, setEsporte] = useState('Beach Tennis');
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  // Sincroniza os lances locais do localStorage com a conta autenticada
  const sincronizarFavoritosLocais = async (usuarioId) => {
    try {
      const salvosLocais = JSON.parse(localStorage.getItem('fox_lances_salvos') || '[]');
      if (!Array.isArray(salvosLocais) || salvosLocais.length === 0) return;

      const registros = salvosLocais
        .filter((item) => item?.id)
        .map((item) => ({
          usuario_id: usuarioId,
          replay_id: item.id,
        }));

      if (registros.length > 0) {
        await supabase.from('favoritos').upsert(registros, { onConflict: 'usuario_id,replay_id' });
      }
    } catch (e) {
      console.warn('Sincronização local opcional:', e);
    }
  };

  // Resolve automaticamente o destino ideal conforme o papel real do usuário
  const resolverDestinoPorPapel = useCallback(
    async (user) => {
      const superAdmin = isSuperAdmin(user);

      // Se veio com ?redirect= explícito e seguro, respeita (validando permissão de /admin)
      if (redirectParam) {
        const destinoSeguro = sanitizarRedirect(redirectParam, '/perfil');
        if (destinoSeguro.startsWith('/admin') && !superAdmin) {
          return '/perfil';
        }
        return destinoSeguro;
      }

      if (superAdmin) {
        return '/admin';
      }

      try {
        const { data: arenasUsuario } = await supabase
          .from('arenas')
          .select('id')
          .eq('usuario_id', user.id)
          .order('nome', { ascending: true });

        if (arenasUsuario && arenasUsuario.length > 0) {
          const idSalvo = localStorage.getItem('fox_arena_id');
          if (!idSalvo || !arenasUsuario.some((a) => a.id === idSalvo)) {
            localStorage.setItem('fox_arena_id', arenasUsuario[0].id);
          }
          return '/dashboard';
        }
      } catch {}

      return '/perfil';
    },
    [redirectParam]
  );

  // Se já estiver logado, redireciona automaticamente para o painel correto
  useEffect(() => {
    let cancelado = false;
    async function verificarSessao() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user && !cancelado) {
        const destino = await resolverDestinoPorPapel(user);
        if (!cancelado) router.replace(destino);
      }
    }
    verificarSessao();
    return () => {
      cancelado = true;
    };
  }, [router, resolverDestinoPorPapel]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setSucesso('');
    setCarregando(true);

    try {
      if (modo === 'recuperar') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || 'Não foi possível processar a solicitação.');
        }
        setSucesso(
          json?.message ||
            'Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.'
        );
        return;
      }

      if (modo === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: senha,
        });

        if (error) throw error;
        if (data?.user) {
          await sincronizarFavoritosLocais(data.user.id);
          const destino = await resolverDestinoPorPapel(data.user);
          setSucesso('Acesso autorizado! Redirecionando...');
          setTimeout(() => router.replace(destino), 450);
        }
      } else {
        // Cadastro público exclusivo para Atletas
        if (!nome.trim()) throw new Error('Por favor, informe seu nome completo.');
        const validacaoSenha = validarNovaSenha(senha);
        if (!validacaoSenha.valido) throw new Error(validacaoSenha.erro);
        if (!aceitouTermos) {
          throw new Error(
            'Você precisa ler e aceitar os Termos de Uso e a Política de Privacidade para criar sua conta.'
          );
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password: senha,
          options: {
            data: {
              nome_completo: nome.trim(),
              esporte_favorito: esporte,
              tipo_usuario: 'atleta',
              termos_aceitos_em: new Date().toISOString(),
            },
          },
        });

        if (error) throw error;
        if (data?.user) {
          await sincronizarFavoritosLocais(data.user.id);
          const destino = sanitizarRedirect(redirectParam, '/perfil');
          setSucesso('Perfil de atleta criado com sucesso! Redirecionando...');
          setTimeout(() => router.replace(destino), 600);
        }
      }
    } catch (err) {
      setErro(err.message || 'E-mail ou senha incorretos. Verifique seus dados.');
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans flex flex-col justify-between relative overflow-x-hidden safe-pb">
      <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />
      <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-[#F8A902]/10 rounded-full blur-[140px] pointer-events-none" />

      {/* HEADER SIMPLES */}
      <header className="w-full max-w-5xl mx-auto px-6 py-4 flex justify-between items-center z-10">
        <Link
          href="/"
          className="text-xs font-semibold text-[#C4CCD8] hover:text-[#ECF0F5] flex items-center gap-1.5 transition-colors"
        >
          <IconArrowLeft className="w-3.5 h-3.5" />
          <span>Voltar ao Início</span>
        </Link>

        <Link href="/" className="flex items-center">
          <BrandLogo variant="wordmark" priority className="h-7 sm:h-8 w-auto" />
        </Link>
      </header>

      {/* CONTAINER CENTRAL */}
      <main className="w-full max-w-md mx-auto px-5 py-6 z-10 flex-1 flex flex-col justify-center">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
          {/* TOPO DO CARD */}
          <div className="text-center space-y-2.5">
            <BrandLogo variant="shield" priority className="w-36 sm:w-44 h-auto mx-auto" />
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F8A902] bg-[#22242A] border border-[#2D3139] px-3 py-1 rounded-full">
                {modo === 'recuperar'
                  ? 'Recuperação de Acesso'
                  : modo === 'login'
                  ? 'Acesso Único Fox Replay'
                  : 'Conta Gratuita de Atleta'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#ECF0F5] tracking-tight uppercase">
              {modo === 'recuperar'
                ? 'Recuperar Minha Senha'
                : modo === 'login'
                ? 'Entrar na Plataforma'
                : 'Crie seu Perfil de Atleta'}
            </h1>
            <p className="text-xs text-[#9FA8B6] font-normal">
              {modo === 'recuperar'
                ? 'Informe seu e-mail cadastrado para receber um link seguro de redefinição.'
                : modo === 'login'
                ? 'Atletas, gestores de arena e administradores entram aqui — você será levado automaticamente ao seu painel.'
                : 'Seus replays favoritados ficam permanentemente salvos na sua conta.'}
            </p>
          </div>

          {motivo === 'gestor' && modo === 'login' && (
            <div className="p-3 rounded-2xl bg-[#F8A902]/12 border border-[#F8A902]/30 text-[#FBBF24] text-xs font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#F8A902] shrink-0" />
              <span>Use o e-mail e senha de Gestor ou Administrador para continuar.</span>
            </div>
          )}

          {/* ABAS SELETORAS */}
          <div className="flex bg-[#0B0C0E] border border-[#2D3139] p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setModo('login');
                setErro('');
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all min-h-[42px] cursor-pointer active:scale-95 ${
                modo === 'login'
                  ? 'bg-[#22242A] text-[#ECF0F5] shadow-xs border border-[#2D3139]'
                  : 'text-[#9FA8B6] hover:text-[#ECF0F5]'
              }`}
            >
              Já tenho conta
            </button>
            <button
              type="button"
              onClick={() => {
                setModo('cadastro');
                setErro('');
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all min-h-[42px] cursor-pointer active:scale-95 ${
                modo === 'cadastro'
                  ? 'bg-[#22242A] text-[#ECF0F5] shadow-xs border border-[#2D3139]'
                  : 'text-[#9FA8B6] hover:text-[#ECF0F5]'
              }`}
            >
              Sou Atleta (Criar Conta)
            </button>
          </div>

          {erro && (
            <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#F87171] rounded-xl text-xs font-medium">
              {erro}
            </div>
          )}
          {sucesso && (
            <div className="p-3 bg-[#22C55E]/10 border border-[#22C55E]/30 text-[#22C55E] rounded-xl text-xs font-medium">
              {sucesso}
            </div>
          )}

          {/* FORMULÁRIO */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {modo === 'cadastro' && (
              <>
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                    Nome Completo
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      inputMode="text"
                      autoComplete="name"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Ex: Matheus Silva"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder:text-[#8A93A2] text-xs font-medium focus:outline-none focus:border-[#F8A902] transition-all min-h-[42px]"
                    />
                    <IconUser className="w-4 h-4 text-[#8A93A2] absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                    Esporte Principal
                  </label>
                  <CustomSelect
                    theme="dark"
                    value={esporte}
                    onChange={(val) => setEsporte(val)}
                    ariaLabel="Esporte Principal"
                    buttonClassName="min-h-[42px]"
                    options={[
                      { value: 'Beach Tennis', label: 'Beach Tennis' },
                      { value: 'Futevôlei', label: 'Futevôlei' },
                      { value: 'Padel', label: 'Padel' },
                      { value: 'Tênis', label: 'Tênis' },
                      { value: 'Vôlei de Praia', label: 'Vôlei de Praia' },
                      { value: 'Futebol Society', label: 'Futebol Society' },
                      { value: 'Outro', label: 'Outro Esporte' },
                    ]}
                  />
                </div>
              </>
            )}

            <div className="space-y-1">
              <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                E-mail
              </label>
              <div className="relative">
                <input
                  type="email"
                  required
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder:text-[#8A93A2] text-xs font-medium focus:outline-none focus:border-[#F8A902] transition-all min-h-[42px]"
                />
                <IconMail className="w-4 h-4 text-[#8A93A2] absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {modo !== 'recuperar' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
                    Senha
                  </label>
                  {modo === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setModo('recuperar');
                        setErro('');
                        setSucesso('');
                      }}
                      className="text-[11px] font-bold text-[#F8A902] hover:text-[#FBBF24] underline cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="password"
                    required
                    minLength={modo === 'cadastro' ? MIN_PASSWORD_LENGTH : undefined}
                    autoComplete={modo === 'login' ? 'current-password' : 'new-password'}
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    placeholder={
                      modo === 'cadastro'
                        ? `Mínimo ${MIN_PASSWORD_LENGTH} caracteres`
                        : 'Sua senha'
                    }
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder:text-[#8A93A2] text-xs font-medium focus:outline-none focus:border-[#F8A902] transition-all min-h-[42px]"
                  />
                  <IconLock className="w-4 h-4 text-[#8A93A2] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            )}

            {modo === 'cadastro' && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[11px] text-[#C4CCD8] leading-relaxed cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={aceitouTermos}
                  onChange={(e) => setAceitouTermos(e.target.checked)}
                  required
                  className="mt-0.5 h-4 w-4 rounded border-[#2D3139] text-[#F8A902] focus:ring-[#F8A902] shrink-0 cursor-pointer accent-[#F8A902]"
                />
                <span>
                  Li e aceito os{' '}
                  <Link
                    href="/termos"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#F8A902] hover:underline font-bold"
                  >
                    Termos de Uso
                  </Link>{' '}
                  e a{' '}
                  <Link
                    href="/privacidade"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#F8A902] hover:underline font-bold"
                  >
                    Política de Privacidade (LGPD)
                  </Link>
                  .
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={carregando}
              className="w-full py-3.5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 mt-2 disabled:opacity-60 cursor-pointer min-h-[48px]"
            >
              <span>
                {carregando
                  ? 'Processando...'
                  : modo === 'recuperar'
                  ? 'Enviar Link de Recuperação'
                  : modo === 'login'
                  ? 'Entrar'
                  : 'Criar Meu Perfil'}
              </span>
              <IconArrowRight className="w-3.5 h-3.5" />
            </button>

            {modo === 'recuperar' && (
              <button
                type="button"
                onClick={() => {
                  setModo('login');
                  setErro('');
                  setSucesso('');
                }}
                className="w-full py-2 text-xs font-bold text-[#9FA8B6] hover:text-[#ECF0F5] cursor-pointer"
              >
                ← Voltar para o login
              </button>
            )}
          </form>

          {modo === 'cadastro' && (
            <div className="p-3 bg-[#F8A902]/10 border border-[#F8A902]/25 rounded-2xl text-[11px] text-[#ECF0F5] space-y-1">
              <span className="font-bold text-[#FBBF24] block">Proteção Permanente de Lances</span>
              <p className="text-[#C4CCD8] leading-relaxed font-normal">
                Os lances gerais da quadra expiram após 5 dias. Ao salvar com seu perfil, suas jogadas favoritas nunca são apagadas.
              </p>
            </div>
          )}

          {/* CTA COMERCIAL PARA NOVAS ARENAS */}
          <div className="text-center pt-2 border-t border-[#2D3139]">
            <p className="text-[11px] text-[#9FA8B6] font-medium">
              Quer levar o Fox Replay para o seu complexo esportivo?{' '}
              <Link href="/para-arenas#contato" className="text-[#F8A902] hover:text-[#FBBF24] underline font-bold">
                Solicitar implantação ➔
              </Link>
            </p>
          </div>
        </div>
      </main>

      <footer className="w-full py-4 text-center z-10 text-[10px] text-[#8A93A2] uppercase tracking-widest font-semibold">
        © {new Date().getFullYear()} FOX REPLAY • TECNOLOGIA ESPORTIVA
      </footer>
    </div>
  );
}

export default function EntrarPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0C0E] flex items-center justify-center text-xs text-[#9FA8B6]">
          Carregando...
        </div>
      }
    >
      <FormularioEntrarUnificado />
    </Suspense>
  );
}
