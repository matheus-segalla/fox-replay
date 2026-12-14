import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { autenticarUsuarioApi } from '@/lib/adminRouteAuth';
import { isSuperAdmin } from '@/lib/auth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { isValidUuid } from '@/lib/validators';
import { invalidarCacheArena } from '@/lib/redisCache';

/**
 * POST /api/cache/revalidate-arena
 * Invalida o cache Redis e a revalidação Next.js de uma arena e da Home pública.
 * Permitido apenas ao gestor dono da arena ou Super Admin.
 */
export async function POST(request) {
  const { user, errorResponse } = await autenticarUsuarioApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'cache_revalidate_arena',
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
    const arenaId = typeof body?.arenaId === 'string' ? body.arenaId.trim() : '';

    if (!isValidUuid(arenaId)) {
      return NextResponse.json({ error: 'ID da arena inválido.' }, { status: 400 });
    }

    const ehSuperAdmin = isSuperAdmin(user);
    if (!ehSuperAdmin) {
      const supabaseAdmin = getSupabaseAdmin();
      const { data: arena, error } = await supabaseAdmin
        .from('arenas')
        .select('id, usuario_id')
        .eq('id', arenaId)
        .maybeSingle();

      if (error || !arena || arena.usuario_id !== user.id) {
        return NextResponse.json(
          { error: 'Sem permissão para revalidar o cache desta arena.' },
          { status: 403 }
        );
      }
    }

    await invalidarCacheArena(arenaId);
    revalidatePath(`/arena/${arenaId}`);
    revalidatePath('/');

    return NextResponse.json({ ok: true, arenaId });
  } catch (err) {
    console.error('Erro em POST /api/cache/revalidate-arena:', err);
    return NextResponse.json(
      { error: 'Erro interno ao revalidar cache da arena.' },
      { status: 500 }
    );
  }
}
