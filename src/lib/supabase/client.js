import { createBrowserClient } from '@supabase/ssr';

let cachedBrowserClient = null;

function getCookieOptions() {
  return {
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * Cria um cliente Supabase para uso no navegador com persistência em cookies (@supabase/ssr).
 */
export function createSupabaseBrowserClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  return createBrowserClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: getCookieOptions(),
  });
}

/**
 * Retorna instância singleton do cliente Supabase no navegador.
 */
export function getSupabaseBrowserClient() {
  if (typeof window === 'undefined') {
    return createSupabaseBrowserClient();
  }
  if (!cachedBrowserClient) {
    cachedBrowserClient = createSupabaseBrowserClient();
  }
  return cachedBrowserClient;
}
