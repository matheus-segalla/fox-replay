import { createClient } from '@supabase/supabase-js';

let cachedAdminClient = null;
const SUPABASE_ADMIN_TIMEOUT_MS = 15_000;
const SUPABASE_STORAGE_TIMEOUT_MS = 30_000;

function fetchComTimeout(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || '';
  const timeoutMs = url.includes('/storage/v1/object/')
    ? SUPABASE_STORAGE_TIMEOUT_MS
    : SUPABASE_ADMIN_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
  return fetch(input, { ...init, signal });
}

/**
 * Retorna um cliente Supabase com privilégios administrativos (service_role).
 * USO EXCLUSIVO NO SERVIDOR (Route Handlers / Server Actions).
 */
export function getSupabaseAdmin() {
  if (typeof window !== 'undefined') {
    throw new Error('supabaseAdmin não pode ser utilizado no navegador.');
  }

  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Variáveis NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórias no servidor.'
    );
  }

  cachedAdminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      fetch: fetchComTimeout,
    },
  });

  return cachedAdminClient;
}
