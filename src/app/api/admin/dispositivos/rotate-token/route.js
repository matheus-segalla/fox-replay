import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { exigirSuperAdminApi } from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { extrairSufixoToken, hashTokenDispositivo } from '@/lib/totemAuth';
import { isValidUuid } from '@/lib/validators';

/**
 * POST /api/admin/dispositivos/rotate-token
 * Rotaciona (gera novo token e retorna uma única vez) ou revoga o token de um dispositivo.
 */
export async function POST(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_rotate_token',
    identificador: user.id,
    limite: 10,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const acao = body?.acao === 'revogar' ? 'revogar' : 'rotacionar';

    if (!isValidUuid(id)) {
      return NextResponse.json({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const agora = new Date().toISOString();

    if (acao === 'revogar') {
      const { data, error } = await supabaseAdmin
        .from('dispositivos')
        .update({
          token_hash: null,
          token_autenticacao: null,
          token_sufixo: null,
          token_rotacionado_em: agora,
        })
        .eq('id', id)
        .select('id, quadra_id, token_sufixo, token_rotacionado_em')
        .maybeSingle();

      if (error || !data) {
        return NextResponse.json(
          { error: 'Não foi possível revogar o token do dispositivo.' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        acao: 'revogar',
        dispositivo_id: data.id,
        token_sufixo: null,
        token_rotacionado_em: data.token_rotacionado_em,
      });
    }

    const novoToken = `fox_tok_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = hashTokenDispositivo(novoToken);
    const tokenSufixo = extrairSufixoToken(novoToken);

    const { data, error } = await supabaseAdmin
      .from('dispositivos')
      .update({
        token_hash: tokenHash,
        token_sufixo: tokenSufixo,
        token_autenticacao: null,
        token_rotacionado_em: agora,
      })
      .eq('id', id)
      .select('id, quadra_id, token_sufixo, token_rotacionado_em')
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: 'Não foi possível rotacionar o token do dispositivo.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      acao: 'rotacionar',
      dispositivo_id: data.id,
      novo_token: novoToken,
      token_sufixo: data.token_sufixo,
      token_rotacionado_em: data.token_rotacionado_em,
    });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/rotate-token:', err);
    return NextResponse.json(
      { error: 'Erro interno ao gerenciar token do dispositivo.' },
      { status: 500 }
    );
  }
}
