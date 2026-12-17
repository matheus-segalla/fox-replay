import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from './supabaseAdmin';
import { createSupabaseServerClient } from './supabase/server';
import { isSuperAdmin } from './auth';

/**
 * Valida a sessão do usuário autenticado via cookies SSR (`getUser()`)
 * com fallback para `Authorization: Bearer <access_token>`.
 */
export async function autenticarUsuarioApi(request) {
  try {
    const supabaseServer = await createSupabaseServerClient();
    const { data, error } = await supabaseServer.auth.getUser();
    if (!error && data?.user) {
      return { user: data.user, errorResponse: null };
    }
  } catch {
    // Segue para fallback por Bearer token quando aplicável
  }

  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Sessão ausente. Faça login novamente.' },
        { status: 401 }
      ),
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Token de sessão inválido.' },
        { status: 401 }
      ),
    };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const { data, error } = await supabaseAdmin.auth.getUser(token);

  if (error || !data?.user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Sessão expirada ou inválida.' },
        { status: 401 }
      ),
    };
  }

  return { user: data.user, errorResponse: null };
}

/**
 * Exige que o chamador seja um Super Admin autenticado (app_metadata.role === 'super_admin').
 */
export async function exigirSuperAdminApi(request) {
  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return { user: null, errorResponse };

  if (!isSuperAdmin(user)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Acesso restrito a Administradores Fox Replay.' },
        { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
      ),
    };
  }

  return { user, errorResponse: null };
}

/**
 * Valida cabeçalho `Origin` em mutações administrativas (POST/PATCH/DELETE)
 * contra o `Host` da requisição para reforçar proteção CSRF além de SameSite=Lax.
 */
export function validarOrigemMutacaoAdmin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return null; // chamadas server-to-server ou curl/same-origin sem header Origin

  try {
    const originUrl = new URL(origin);
    const hostHeader = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();

    if (!hostHeader) return null;

    if (originUrl.host.toLowerCase() !== hostHeader) {
      return NextResponse.json(
        { error: 'Origem da requisição não autorizada.' },
        { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
      );
    }
  } catch {
    return NextResponse.json(
      { error: 'Cabeçalho Origin inválido.' },
      { status: 403, headers: { 'Cache-Control': 'no-store, private' } }
    );
  }

  return null;
}

/**
 * Retorna NextResponse JSON com headers explícitos `Cache-Control: no-store, private`.
 */
export function jsonAdminNoStore(payload, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('Cache-Control', 'no-store, private');
  return NextResponse.json(payload, { ...init, headers });
}

/**
 * Registra ação administrativa crítica em `public.admin_audit_logs` de forma fail-safe
 * (nunca quebra a operação caso a migração 017 ainda não tenha sido aplicada).
 */
export async function registrarAuditoriaAdmin(
  supabaseAdmin,
  { actor, action, targetType, targetId = null, metadata = {} }
) {
  if (!supabaseAdmin || !action || !targetType) return;
  try {
    await supabaseAdmin.from('admin_audit_logs').insert([
      {
        actor_id: actor?.id || null,
        actor_email: actor?.email || null,
        action: String(action).slice(0, 80),
        target_type: String(targetType).slice(0, 40),
        target_id: targetId ? String(targetId).slice(0, 128) : null,
        metadata: metadata && typeof metadata === 'object' ? metadata : {},
      },
    ]);
  } catch {
    // Fail-open para não bloquear operação NOC caso tabela ainda não exista
  }
}

/**
 * Extrai o caminho interno de um objeto dentro do bucket `replays` a partir da URL pública.
 */
export function extrairCaminhoBucketReplays(publicUrl) {
  if (!publicUrl || typeof publicUrl !== 'string') return null;
  const marcador = '/storage/v1/object/public/replays/';
  const idx = publicUrl.indexOf(marcador);
  if (idx === -1) return null;
  return decodeURIComponent(publicUrl.slice(idx + marcador.length).split('?')[0]);
}
