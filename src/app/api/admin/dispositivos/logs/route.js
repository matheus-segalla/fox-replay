import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';

/**
 * GET /api/admin/dispositivos/logs?dispositivoId=<uuid>
 * Retorna os últimos 50 eventos/erros registrados pelo totem.
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_logs_get',
    identificador: user.id,
    limite: 30,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const dispositivoId = (searchParams.get('dispositivoId') || '').trim();

    if (!isValidUuid(dispositivoId)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('totem_logs')
      .select('id, nivel, categoria, mensagem, detalhes, criado_em')
      .eq('dispositivo_id', dispositivoId)
      .order('criado_em', { ascending: false })
      .limit(50);

    if (error) {
      if (error.code === '42P01') {
        return jsonAdminNoStore({
          logs: [],
          aviso:
            'Tabela totem_logs ainda não criada. Execute supabase/migrations/004_totem_logs.sql no Supabase.',
        });
      }
      throw error;
    }

    return jsonAdminNoStore({ logs: data || [] });
  } catch (err) {
    console.error('Erro em GET /api/admin/dispositivos/logs:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao buscar logs do dispositivo.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/dispositivos/logs?dispositivoId=<uuid>
 * Limpa o histórico de logs e o último erro registrado do dispositivo.
 */
export async function DELETE(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_logs_delete',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const dispositivoId = (searchParams.get('dispositivoId') || '').trim();

    if (!isValidUuid(dispositivoId)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();

    const { error: errLogs } = await supabaseAdmin
      .from('totem_logs')
      .delete()
      .eq('dispositivo_id', dispositivoId);

    if (errLogs && errLogs.code !== '42P01') {
      console.error('Erro Supabase ao excluir totem_logs:', errLogs);
      return jsonAdminNoStore(
        { error: 'Falha ao limpar logs do dispositivo.' },
        { status: 500 }
      );
    }

    const { error: errDisp } = await supabaseAdmin
      .from('dispositivos')
      .update({ ultimo_erro: null, ultimo_erro_em: null })
      .eq('id', dispositivoId);

    if (errDisp && errDisp.code !== '42703') {
      console.error('Erro Supabase ao limpar ultimo_erro em dispositivos:', errDisp);
      return jsonAdminNoStore(
        { error: 'Falha ao atualizar status de erro do dispositivo.' },
        { status: 500 }
      );
    }

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: 'dispositivo.clear_logs',
      targetType: 'dispositivo',
      targetId: dispositivoId,
    });

    return jsonAdminNoStore({ ok: true });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/dispositivos/logs:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao limpar logs do dispositivo.' },
      { status: 500 }
    );
  }
}
