import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { contemRtspMascarada, isValidUuid } from '@/lib/validators';
import { cacheDel } from '@/lib/redisCache';

function validarUrlRtsp(url) {
  if (!url) return true;
  if (url.length > 512) return false;
  if (/[\s\x00-\x1f\x7f"']/.test(url)) return false;
  return /^rtsps?:\/\/.+/i.test(url);
}

/**
 * POST /api/admin/dispositivos/pair
 * Encapsula a RPC `vincular_totem_por_codigo` com rate limit, validação de Origin,
 * validação RTSP e registro em `admin_audit_logs`.
 */
export async function POST(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, supabaseServer: sbAutenticado, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_pair',
    identificador: user.id,
    limite: 15,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas tentativas de pareamento. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const quadraId = typeof body?.quadra_id === 'string' ? body.quadra_id.trim() : '';
    let codigo = typeof body?.codigo === 'string' ? body.codigo.trim().toUpperCase() : '';
    const cameraUrl = typeof body?.camera_url === 'string' ? body.camera_url.trim() || null : null;

    if (!isValidUuid(quadraId)) {
      return jsonAdminNoStore({ error: 'ID da quadra inválido.' }, { status: 400 });
    }

    if (codigo.length === 6 && !codigo.includes('-')) {
      codigo = `${codigo.substring(0, 3)}-${codigo.substring(3, 6)}`;
    }
    if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(codigo)) {
      return jsonAdminNoStore(
        { error: 'Código de pareamento inválido. Use o formato XXX-XXX exibido na TV.' },
        { status: 400 }
      );
    }

    if (cameraUrl && contemRtspMascarada(cameraUrl)) {
      return jsonAdminNoStore(
        { error: 'Informe a URL RTSP completa com a senha real.' },
        { status: 400 }
      );
    }
    if (cameraUrl && !validarUrlRtsp(cameraUrl)) {
      return jsonAdminNoStore(
        { error: 'URL RTSP inválida. Deve iniciar com rtsp:// ou rtsps:// sem espaços ou aspas.' },
        { status: 400 }
      );
    }

    const supabaseServer = sbAutenticado || (await createSupabaseServerClient());
    const { data, error } = await supabaseServer.rpc('vincular_totem_por_codigo', {
      p_codigo: codigo,
      p_quadra_id: quadraId,
      p_camera_url: cameraUrl,
    });

    if (error) {
      return jsonAdminNoStore(
        { error: error.message || 'Código inválido, expirado ou já vinculado.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    await Promise.all([
      cacheDel('cache:noc:overview:v1'),
      registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: 'dispositivo.pair',
        targetType: 'quadra',
        targetId: quadraId,
        metadata: {
          possui_camera_url: Boolean(cameraUrl),
        },
      }),
    ]);

    return jsonAdminNoStore({ ok: true, resultado: data }, { status: 201 });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/pair:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao vincular totem.' }, { status: 500 });
  }
}
