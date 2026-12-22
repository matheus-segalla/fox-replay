import { NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';
import { isSuperAdmin } from '@/lib/auth';

function redirecionarComCookies(destinoUrl, baseResponse) {
  const redirectResponse = NextResponse.redirect(destinoUrl);
  for (const cookie of baseResponse.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  return redirectResponse;
}

export async function proxy(request) {
  const { pathname, search } = request.nextUrl;
  const { supabase, user, response } = await updateSession(request);

  const ehRotaAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  const ehRotaAtivar = pathname === '/ativar' || pathname.startsWith('/ativar/');
  const ehRotaDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/');

  if (!ehRotaAdmin && !ehRotaAtivar && !ehRotaDashboard) {
    return response;
  }

  if (!user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/entrar';
    loginUrl.search = '';
    loginUrl.searchParams.set('motivo', 'gestor');
    loginUrl.searchParams.set('redirect', `${pathname}${search}`);
    return redirecionarComCookies(loginUrl, response);
  }

  const superAdmin = isSuperAdmin(user);

  if ((ehRotaAdmin || ehRotaAtivar) && !superAdmin) {
    const perfilUrl = request.nextUrl.clone();
    perfilUrl.pathname = '/perfil';
    perfilUrl.search = '';
    return redirecionarComCookies(perfilUrl, response);
  }

  if (ehRotaDashboard && !superAdmin) {
    const { count, error } = await supabase
      .from('arenas')
      .select('id', { count: 'exact', head: true })
      .eq('usuario_id', user.id);

    if (error || (count || 0) === 0) {
      const perfilUrl = request.nextUrl.clone();
      perfilUrl.pathname = '/perfil';
      perfilUrl.search = '';
      return redirecionarComCookies(perfilUrl, response);
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|api/totem/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4|woff2?|webmanifest)$).*)',
  ],
};
