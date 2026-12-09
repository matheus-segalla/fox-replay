import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

function getCookieOptions() {
  return {
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * Cria um cliente Supabase no servidor (Server Components / Route Handlers)
 * utilizando cookies gerenciados pelo `@supabase/ssr`.
 */
export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  const baseOptions = getCookieOptions();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: baseOptions,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, {
                ...options,
                ...baseOptions,
              });
            });
          } catch {
            // Em Server Components somente leitura, setAll pode falhar silenciosamente;
            // o refresh dos cookies é garantido pelo proxy.js.
          }
        },
      },
    }
  );
}
