import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { exigirSuperAdminApi } from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { contemRtspMascarada, isValidUuid, mascararUrlRtsp } from '@/lib/validators';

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
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_dispositivos_patch',
    identificador: user.id,
    limite: 20,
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
    const id = (body?.id || '').trim();
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const cameraUrl = typeof body?.camera_url === 'string' ? body.camera_url.trim() || null : null;
    if (cameraUrl && contemRtspMascarada(cameraUrl)) {
      return NextResponse.json(
        { error: 'Informe a URL RTSP completa com a senha real (não envie credenciais mascaradas).' },
        { status: 400 }
      );
    }
    if (cameraUrl && !validarUrlRtsp(cameraUrl)) {
      return NextResponse.json(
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
      return NextResponse.json({ error: 'Falha ao atualizar dispositivo.' }, { status: 400 });
    }

    return NextResponse.json({
      dispositivo: {
        ...data,
        camera_url: mascararUrlRtsp(data.camera_url),
      },
    });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/dispositivos:', err);
    return NextResponse.json({ error: 'Erro interno ao atualizar dispositivo.' }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/dispositivos
 * Desvincula um totem (ex.: equipamento com defeito ou substituição em campo).
 */
export async function DELETE(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_dispositivos_delete',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = (searchParams.get('id') || '').trim();
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { error } = await supabaseAdmin.from('dispositivos').delete().eq('id', id);

    if (error) {
      console.error('Erro Supabase em DELETE /api/admin/dispositivos:', error);
      return NextResponse.json({ error: 'Falha ao desvincular dispositivo.' }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/dispositivos:', err);
    return NextResponse.json({ error: 'Erro interno ao desvincular dispositivo.' }, { status: 500 });
  }
}
