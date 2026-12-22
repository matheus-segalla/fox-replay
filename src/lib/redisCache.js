import crypto from 'node:crypto';

/**
 * Cache distribuído via Upstash Redis REST com fail-open estrito.
 * Qualquer ausência de credenciais, erro de rede ou timeout retorna `null`/`false`
 * sem lançar exceções, preservando a disponibilidade da aplicação.
 */

const REDIS_TIMEOUT_MS = 1500;
const INCR_WITH_TTL_LUA = `
local v = redis.call('INCR', KEYS[1])
if v == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return v
`;
const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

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

/**
 * Lê uma string bruta do Redis (útil para contadores numéricos).
 * @param {string} key
 * @returns {Promise<{ ok: boolean, value: string | null }>}
 */
export async function cacheGetString(key) {
  if (!key || typeof key !== 'string') return { ok: false, value: null };
  const { ok, result } = await execUpstashCommand(['GET', key]);
  if (!ok) return { ok: false, value: null };
  return { ok: true, value: result === null || result === undefined ? null : String(result) };
}

/**
 * Incrementa um contador atômico no Redis aplicando TTL apenas na criação (`INCR` == 1).
 * @param {string} key
 * @param {number} ttlSeconds
 * @returns {Promise<{ ok: boolean, value: number | null }>}
 */
export async function cacheIncrWithTtl(key, ttlSeconds) {
  if (!key || typeof key !== 'string') return { ok: false, value: null };
  const ttl = Math.max(1, Math.floor(Number(ttlSeconds) || 60));
  const { ok, result } = await execUpstashCommand([
    'EVAL',
    INCR_WITH_TTL_LUA,
    '1',
    key,
    String(ttl),
  ]);
  if (!ok) return { ok: false, value: null };
  const parsed = Number(result);
  return Number.isFinite(parsed) ? { ok: true, value: parsed } : { ok: false, value: null };
}

/**
 * Tenta adquirir um lock distribuído curto (`SET key token NX EX ttl`).
 * @param {string} key
 * @param {number} ttlSeconds
 * @returns {Promise<{ ok: boolean, acquired: boolean, token: string | null }>}
 */
export async function cacheAcquireLock(key, ttlSeconds = 20) {
  if (!key || typeof key !== 'string') return { ok: false, acquired: false, token: null };
  const ttl = Math.max(1, Math.floor(Number(ttlSeconds) || 20));
  const token = crypto.randomUUID();
  const { ok, result } = await execUpstashCommand(['SET', key, token, 'NX', 'EX', String(ttl)]);
  if (!ok) return { ok: false, acquired: false, token: null };
  return { ok: true, acquired: result === 'OK', token: result === 'OK' ? token : null };
}

/**
 * Libera um lock distribuído somente se o token ainda pertencer ao chamador.
 * @param {string} key
 * @param {string | null} token
 * @returns {Promise<boolean>}
 */
export async function cacheReleaseLock(key, token) {
  if (!key || !token) return false;
  const { ok } = await execUpstashCommand(['EVAL', RELEASE_LOCK_LUA, '1', key, token]);
  return ok;
}
