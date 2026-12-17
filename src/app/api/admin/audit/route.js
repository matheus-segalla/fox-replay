import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { exigirSuperAdminApi, jsonAdminNoStore } from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';

/**
 * GET /api/admin/audit
 * Retorna os últimos registros da trilha de auditoria administrativa (`admin_audit_logs`).
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_audit_get',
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
    const limitRaw = parseInt(searchParams.get('limit') || '40', 10);
    const limit = Number.isFinite(limitRaw) ? Math.max(10, Math.min(100, limitRaw)) : 40;

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('admin_audit_logs')
      .select('id, actor_email, action, target_type, target_id, metadata, criado_em')
      .order('criado_em', { ascending: false })
      .limit(limit);

    if (error) {
      if (error.code === '42P01') {
        return jsonAdminNoStore({ logs: [], tabelaAusente: true });
      }
      throw error;
    }

    return jsonAdminNoStore({ logs: data || [], tabelaAusente: false });
  } catch (err) {
    console.error('Erro em GET /api/admin/audit:', err);
    return jsonAdminNoStore(
      { error: 'Falha ao consultar trilha de auditoria.' },
      { status: 500 }
    );
  }
}
