'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import BrandLogo from '@/components/BrandLogo';
import { supabase } from '@/lib/supabase';
import { MIN_PASSWORD_LENGTH, validarNovaSenha } from '@/lib/validators';

function ConteudoRedefinirSenha() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const tokenHash = searchParams.get('token_hash') || '';
  const typeParam = searchParams.get('type') || 'recovery';
  const codeParam = searchParams.get('code') || '';
  const errorDesc = searchParams.get('error_description') || '';

  const [novaSenha, setNovaSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const temCredencialUrl = Boolean(tokenHash || codeParam);

  const handleConfirmar = async (e) => {
    e.preventDefault();
    setErro('');
    setSucesso('');

    const validacao = validarNovaSenha(novaSenha);
    if (!validacao.valido) {
      setErro(validacao.erro);
      return;
    }

    if (novaSenha !== confirmarSenha) {
      setErro('As senhas digitadas não conferem.');
      return;
    }

    setProcessando(true);
    try {
      // Consome o token SOMENTE após interação explícita (submit),
      // protegendo contra scanners corporativos / pré-carregamento de links.
      if (tokenHash) {
        const otpType = typeParam === 'invite' ? 'invite' : 'recovery';
        const { error: errOtp } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: otpType,
        });
        if (errOtp) throw errOtp;
      } else if (codeParam) {
        const { error: errCode } = await supabase.auth.exchangeCodeForSession(codeParam);
        if (errCode) throw errCode;
      } else {
        const { data: userRes, error: errUser } = await supabase.auth.getUser();
        if (errUser || !userRes?.user) {
          throw new Error('Link inválido ou expirado. Solicite uma nova recuperação de senha.');
        }
      }

      const { error: errUpdate } = await supabase.auth.updateUser({
        password: novaSenha,
      });
      if (errUpdate) throw errUpdate;

      setSucesso('Senha definida com sucesso! Redirecionando...');
      const destino = typeParam === 'invite' ? '/dashboard' : '/entrar';
      setTimeout(() => router.replace(destino), 1000);
    } catch (err) {
      setErro(
        err?.message ||
          'Não foi possível validar este link. Ele pode ter expirado ou já ter sido utilizado.'
      );
    } finally {
      setProcessando(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0C0E] text-[#ECF0F5] font-sans flex flex-col justify-between relative overflow-x-hidden safe-pb">
      <div className="absolute inset-0 fox-editorial-grid [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-45 pointer-events-none" />

      <header className="w-full max-w-5xl mx-auto px-6 py-4 flex justify-between items-center z-10">
        <Link href="/entrar" className="text-xs font-semibold text-[#C4CCD8] hover:text-[#ECF0F5]">
          ← Voltar ao Login
        </Link>
        <Link href="/" className="flex items-center">
          <BrandLogo variant="wordmark" priority className="h-7 sm:h-8 w-auto" />
        </Link>
      </header>

      <main className="w-full max-w-md mx-auto px-5 py-8 z-10 flex-1 flex flex-col justify-center">
        <div className="bg-[#18191C] border border-[#2D3139] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="text-center space-y-2.5">
            <BrandLogo variant="shield" priority className="w-36 sm:w-44 h-auto mx-auto" />
            <span className="inline-block text-[11px] font-bold text-[#F8A902] bg-[#22242A] border border-[#2D3139] px-3 py-1 rounded-full">
              {typeParam === 'invite' ? 'Ativação de Conta' : 'Recuperação Segura'}
            </span>
            <h1 className="text-xl font-black text-[#ECF0F5] uppercase tracking-tight">
              Definir Nova Senha
            </h1>
            <p className="text-xs text-[#9FA8B6]">
              Escolha uma senha forte com no mínimo {MIN_PASSWORD_LENGTH} caracteres.
            </p>
          </div>

          {errorDesc && (
            <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#F87171] rounded-xl text-xs font-medium">
              {errorDesc}
            </div>
          )}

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

          {!temCredencialUrl && !erro && (
            <div className="p-3 bg-[#F8A902]/10 border border-[#F8A902]/30 text-[#FBBF24] rounded-xl text-xs">
              Se você acessou esta página diretamente sem um link de e-mail,{' '}
              <Link href="/entrar" className="underline font-bold">
                solicite uma nova recuperação em Entrar
              </Link>
              .
            </div>
          )}

          <form onSubmit={handleConfirmar} className="space-y-4">
            <div className="space-y-1">
              <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder:text-[#8A93A2] text-xs font-medium focus:outline-none focus:border-[#F8A902] min-h-[42px]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[10px] font-bold uppercase text-[#8A93A2] tracking-wider">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0C0E] border border-[#2D3139] text-[#ECF0F5] placeholder:text-[#8A93A2] text-xs font-medium focus:outline-none focus:border-[#F8A902] min-h-[42px]"
              />
            </div>

            <button
              type="submit"
              disabled={processando || Boolean(sucesso)}
              className="w-full py-3.5 rounded-xl bg-[#F8A902] hover:bg-[#FBBF24] text-[#0B0C0E] font-extrabold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 disabled:opacity-60 cursor-pointer min-h-[48px]"
            >
              {processando ? 'Validando e Salvando...' : 'Confirmar e Salvar Senha'}
            </button>
          </form>
        </div>
      </main>

      <footer className="w-full py-4 text-center z-10 text-[10px] text-[#8A93A2] uppercase tracking-widest font-semibold">
        © {new Date().getFullYear()} FOX REPLAY • TECNOLOGIA ESPORTIVA
      </footer>
    </div>
  );
}

export default function RedefinirSenhaPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0C0E] flex items-center justify-center text-xs text-[#9FA8B6]">
          Carregando...
        </div>
      }
    >
      <ConteudoRedefinirSenha />
    </Suspense>
  );
}
