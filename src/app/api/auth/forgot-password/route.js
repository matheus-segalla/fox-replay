import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getServerAppUrl } from '@/lib/appUrl';
import { verificarRateLimit } from '@/lib/rateLimit';

const MENSAGEM_GENERICA =
  'Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.';

/**
 * POST /api/auth/forgot-password
 * Dispara e-mail de recuperação de senha usando URL base fixa de ambiente
 * e resposta sempre genérica para evitar enumeração de contas.
 */
export async function POST(request) {
  const rl = await verificarRateLimit(request, {
    chave: 'auth_forgot_password',
    limite: 5,
    janelaMs: 15 * 60_000,
    failClosed: true,
  });

  if (!rl.permitido) {
    return NextResponse.json(
      {
        error: rl.unavailable
          ? 'Serviço de recuperação temporariamente indisponível. Tente novamente em instantes.'
          : 'Muitas solicitações. Aguarde alguns minutos e tente novamente.',
      },
      {
        status: rl.unavailable ? 503 : 429,
        headers: { 'Retry-After': String(rl.retryAfterSegundos) },
      }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Informe um e-mail válido.' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !anonKey) {
      throw new Error('Configuração do Supabase ausente.');
    }

    const supabaseEfemero = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const redirectTo = `${getServerAppUrl()}/redefinir-senha`;
    const { error } = await supabaseEfemero.auth.resetPasswordForEmail(email, {
      redirectTo,
    });

    if (error) {
      console.warn('Aviso em forgot-password (resposta genérica mantida):', error.message);
    }

    return NextResponse.json({
      ok: true,
      message: MENSAGEM_GENERICA,
    });
  } catch (err) {
    console.error('Erro em POST /api/auth/forgot-password:', err);
    return NextResponse.json({
      ok: true,
      message: MENSAGEM_GENERICA,
    });
  }
}
