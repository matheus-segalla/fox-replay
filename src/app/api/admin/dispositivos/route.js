import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { contemRtspMascarada, isValidUuid, mascararUrlRtsp } from '@/lib/validators';
import { cacheDel } from '@/lib/redisCache';

function validarUrlRtsp(url) {
  if (!url) return true;
  if (url.length > 512) return false;
  if (/[\s\x00-\x1f\x7f"']/.test(url)) return false;
  return /^rtsps?:\/\/.+/i.test(url);
}

/**
 * PATCH /api/admin/dispositivos
 * Atualiza a URL RTSP (`camera_url`) de um dispositivo/totem vinculado.
 */
export async function PATCH(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_dispositivos_patch',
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
    const body = await request.json().catch(() => null);
    const id = (body?.id || '').trim();
    if (!isValidUuid(id)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const cameraUrl = typeof body?.camera_url === 'string' ? body.camera_url.trim() || null : null;
    if (cameraUrl && contemRtspMascarada(cameraUrl)) {
      return jsonAdminNoStore(
        { error: 'Informe a URL RTSP completa com a senha real (não envie credenciais mascaradas).' },
        { status: 400 }
      );
    }
    if (cameraUrl && !validarUrlRtsp(cameraUrl)) {
      return jsonAdminNoStore(
        { error: 'URL RTSP inválida. Deve iniciar com rtsp:// ou rtsps:// sem espaços ou aspas.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('dispositivos')
      .update({ camera_url: cameraUrl })
      .eq('id', id)
      .select('id, quadra_id, camera_url')
      .single();

    if (error) {
      console.error('Erro Supabase em PATCH /api/admin/dispositivos:', error);
      return jsonAdminNoStore({ error: 'Falha ao atualizar dispositivo.' }, { status: 400 });
    }

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: 'dispositivo.update_rtsp',
      targetType: 'dispositivo',
      targetId: id,
      metadata: { possui_camera_url: Boolean(cameraUrl) },
    });

    return jsonAdminNoStore({
      dispositivo: {
        ...data,
        camera_url: mascararUrlRtsp(data.camera_url),
      },
    });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/dispositivos:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao atualizar dispositivo.' }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/dispositivos
 * Desvincula um totem (ex.: equipamento com defeito ou substituição em campo).
 */
export async function DELETE(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_dispositivos_delete',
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
    const id = (searchParams.get('id') || '').trim();
    if (!isValidUuid(id)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { error } = await supabaseAdmin.from('dispositivos').delete().eq('id', id);

    if (error) {
      console.error('Erro Supabase em DELETE /api/admin/dispositivos:', error);
      return jsonAdminNoStore({ error: 'Falha ao desvincular dispositivo.' }, { status: 400 });
    }

    await Promise.all([
      cacheDel('cache:noc:overview:v1'),
      registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: 'dispositivo.unlink',
        targetType: 'dispositivo',
        targetId: id,
      }),
    ]);

    return jsonAdminNoStore({ ok: true });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/dispositivos:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao desvincular dispositivo.' }, { status: 500 });
  }
}
