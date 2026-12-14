import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { autenticarUsuarioApi } from '@/lib/adminRouteAuth';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { verificarRateLimit } from '@/lib/rateLimit';
import { validarNovaSenha } from '@/lib/validators';

/**
 * POST /api/auth/change-password
 * Exige confirmação da senha atual (reautenticação) e mínimo de 10 caracteres
 * antes de atualizar a senha do usuário autenticado.
 */
export async function POST(request) {
  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'auth_change_password',
    identificador: user.id,
    limite: 5,
    janelaMs: 15 * 60_000,
  });

  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas tentativas de alteração de senha. Aguarde alguns minutos.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const senhaAtual = typeof body?.senhaAtual === 'string' ? body.senhaAtual : '';
    const novaSenha = typeof body?.novaSenha === 'string' ? body.novaSenha : '';

    if (!senhaAtual) {
      return NextResponse.json(
        { error: 'Informe sua senha atual para confirmar a alteração.' },
        { status: 400 }
      );
    }

    const validacao = validarNovaSenha(novaSenha);
    if (!validacao.valido) {
      return NextResponse.json({ error: validacao.erro }, { status: 400 });
    }

    if (!user.email) {
      return NextResponse.json(
        { error: 'Conta sem e-mail associado para reautenticação.' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const supabaseEfemero = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { error: errReauth } = await supabaseEfemero.auth.signInWithPassword({
      email: user.email,
      password: senhaAtual,
    });

    if (errReauth) {
      return NextResponse.json(
        { error: 'Senha atual incorreta.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { error: errUpdate } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
      password: novaSenha,
    });

    if (errUpdate) {
      console.error('Erro ao atualizar senha no Supabase:', errUpdate);
      return NextResponse.json(
        { error: 'Não foi possível atualizar a senha. Verifique os requisitos e tente novamente.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Erro em POST /api/auth/change-password:', err);
    return NextResponse.json(
      { error: 'Erro interno ao alterar senha.' },
      { status: 500 }
    );
  }
}
