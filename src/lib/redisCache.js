/**
 * Cache distribuído via Upstash Redis REST com fail-open estrito.
 * Qualquer ausência de credenciais, erro de rede ou timeout retorna `null`/`false`
 * sem lançar exceções, preservando a disponibilidade da aplicação.
 */

const REDIS_TIMEOUT_MS = 1500;

function getUpstashConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim()?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url, token };
}

async function execUpstashCommand(commandArgs) {
  const cfg = getUpstashConfig();
  if (!cfg) return { ok: false, result: null };

  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commandArgs),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (!res.ok) {
      return { ok: false, result: null };
    }

    const data = await res.json().catch(() => null);
    if (!data || data.error) {
      return { ok: false, result: null };
    }

    return { ok: true, result: data.result ?? null };
  } catch {
    return { ok: false, result: null };
  }
}

/**
 * Lê e desserializa um valor JSON do Redis.
 * Retorna `null` em miss, JSON inválido ou indisponibilidade.
 * @param {string} key
 * @returns {Promise<any | null>}
 */
export async function cacheGetJson(key) {
  if (!key || typeof key !== 'string') return null;

  const { ok, result } = await execUpstashCommand(['GET', key]);
  if (!ok || typeof result !== 'string' || !result) {
    return null;
  }

  try {
    return JSON.parse(result);
  } catch {
    return null;
  }
}

/**
 * Grava um valor JSON no Redis com TTL em segundos.
 * @param {string} key
 * @param {any} value
 * @param {number} ttlSeconds
 * @returns {Promise<boolean>}
 */
export async function cacheSetJson(key, value, ttlSeconds) {
  if (!key || typeof key !== 'string') return false;
  const ttl = Math.max(1, Math.floor(Number(ttlSeconds) || 60));

  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }

  const { ok } = await execUpstashCommand(['SET', key, serialized, 'EX', String(ttl)]);
  return ok;
}

/**
 * Remove uma ou mais chaves do Redis.
 * @param  {...string} keys
 * @returns {Promise<boolean>}
 */
export async function cacheDel(...keys) {
  const validKeys = keys.filter((k) => typeof k === 'string' && k.length > 0);
  if (validKeys.length === 0) return false;

  const { ok } = await execUpstashCommand(['DEL', ...validKeys]);
  return ok;
}

/**
 * Invalida as chaves públicas de cache associadas a uma arena e à listagem geral.
 * @param {string | null | undefined} arenaId
 * @returns {Promise<boolean>}
 */
export async function invalidarCacheArena(arenaId) {
  const keys = ['cache:arenas:publicas'];
  if (arenaId && typeof arenaId === 'string') {
    keys.push(`cache:arena:${arenaId}:meta`);
  }
  return cacheDel(...keys);
}
