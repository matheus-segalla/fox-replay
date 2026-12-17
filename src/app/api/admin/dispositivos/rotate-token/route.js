import crypto from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { extrairSufixoToken, hashTokenDispositivo } from '@/lib/totemAuth';
import { isValidUuid } from '@/lib/validators';

/**
 * POST /api/admin/dispositivos/rotate-token
 * Rotaciona (gera novo token e retorna uma única vez) ou revoga o token de um dispositivo.
 */
export async function POST(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_rotate_token',
    identificador: user.id,
    limite: 10,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const acao = body?.acao === 'revogar' ? 'revogar' : 'rotacionar';

    if (!isValidUuid(id)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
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
        return jsonAdminNoStore(
          { error: 'Não foi possível revogar o token do dispositivo.' },
          { status: 400 }
        );
      }

      await registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: 'dispositivo.revoke_token',
        targetType: 'dispositivo',
        targetId: data.id,
      });

      return jsonAdminNoStore({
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
      return jsonAdminNoStore(
        { error: 'Não foi possível rotacionar o token do dispositivo.' },
        { status: 400 }
      );
    }

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: 'dispositivo.rotate_token',
      targetType: 'dispositivo',
      targetId: data.id,
      metadata: { token_sufixo: data.token_sufixo },
    });

    return jsonAdminNoStore({
      ok: true,
      acao: 'rotacionar',
      dispositivo_id: data.id,
      novo_token: novoToken,
      token_sufixo: data.token_sufixo,
      token_rotacionado_em: data.token_rotacionado_em,
    });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/rotate-token:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao gerenciar token do dispositivo.' },
      { status: 500 }
    );
  }
}
