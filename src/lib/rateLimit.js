import crypto from 'node:crypto';
import { cacheGetString, cacheIncrWithTtl } from './redisCache';

/**
 * Rate Limiter em janela deslizante com suporte distribuído via Upstash Redis REST
 * e fallback seguro em memória para desenvolvimento local ou indisponibilidade do Redis.
 */

const buckets = new Map();
const authFailBuckets = new Map();
const MAX_BUCKETS = 5000;
const WARN_THROTTLE_MS = 60_000;
let ultimoExpurgo = Date.now();
let ultimoWarnUpstashMs = 0;

function warnUpstashThrottled(msg, detail) {
  const agora = Date.now();
  if (agora - ultimoWarnUpstashMs < WARN_THROTTLE_MS) return;
  ultimoWarnUpstashMs = agora;
  console.warn(msg, detail);
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestTs = oldest[2] and tonumber(oldest[2]) or now
  local retryAfterMs = math.max(1000, window - (now - oldestTs))
  return { 0, 0, retryAfterMs }
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return { 1, math.max(0, limit - (count + 1)), 0 }
`;

function sanitizarIp(raw) {
  if (typeof raw !== 'string') return null;
  let clean = raw.trim();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  if (!/^[0-9a-fA-F:.]{1,64}$/.test(clean)) {
    return null;
  }
  return clean;
}

/**
 * Extrai o IP do cliente de forma segura conforme o ambiente de execução.
 * Na Vercel, confia exclusivamente em `x-vercel-forwarded-for` (injetado pela borda)
 * com fallback em `x-real-ip`. Fora da Vercel, ignora `x-vercel-forwarded-for`.
 * @param {Request} request
 * @returns {string}
 */
export function extrairIpCliente(request) {
  if (!request?.headers) return 'unknown';

  if (process.env.VERCEL) {
    const vercelIp = request.headers.get('x-vercel-forwarded-for');
    if (vercelIp) {
      const primeiro = sanitizarIp(vercelIp.split(',')[0]);
      if (primeiro) return primeiro;
    }

    const realIp = sanitizarIp(request.headers.get('x-real-ip'));
    if (realIp) return realIp;

    return 'unknown';
  }

  const realIp = sanitizarIp(request.headers.get('x-real-ip'));
  if (realIp) return realIp;

  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const partes = xff
      .split(',')
      .map((s) => sanitizarIp(s))
      .filter(Boolean);
    if (partes.length > 0) return partes[partes.length - 1];
  }

  return 'unknown';
}

function limparBucketsExpirados(agora) {
  for (const [k, entry] of buckets.entries()) {
    if (!entry || entry.expiraEm <= agora) {
      buckets.delete(k);
      continue;
    }

    const ativos = entry.registros.filter((ts) => agora - ts < entry.janelaMs);
    if (ativos.length === 0) {
      buckets.delete(k);
    } else {
      entry.registros = ativos;
      entry.expiraEm = ativos[ativos.length - 1] + entry.janelaMs;
    }
  }
  ultimoExpurgo = agora;
}

function verificarRateLimitMemoria(bucketKey, limite, janelaMs, agora) {
  if (agora - ultimoExpurgo > 5 * 60_000 || buckets.size > MAX_BUCKETS) {
    limparBucketsExpirados(agora);
    if (buckets.size > MAX_BUCKETS) {
      // Remove os mais antigos caso ainda exceda o teto sob ataque
      const excesso = buckets.size - MAX_BUCKETS;
      let removidos = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        removidos += 1;
        if (removidos >= excesso) break;
      }
    }
  }

  const entry = buckets.get(bucketKey);
  const recentes = entry
    ? entry.registros.filter((ts) => agora - ts < janelaMs)
    : [];

  if (recentes.length >= limite) {
    const maisAntigo = recentes[0] || agora;
    const retryAfterMs = Math.max(1000, janelaMs - (agora - maisAntigo));
    buckets.set(bucketKey, {
      registros: recentes,
      janelaMs,
      expiraEm: recentes[recentes.length - 1] + janelaMs,
    });
    return {
      permitido: false,
      restante: 0,
      retryAfterSegundos: Math.ceil(retryAfterMs / 1000),
      unavailable: false,
    };
  }

  recentes.push(agora);
  buckets.set(bucketKey, {
    registros: recentes,
    janelaMs,
    expiraEm: agora + janelaMs,
  });

  return {
    permitido: true,
    restante: Math.max(0, limite - recentes.length),
    retryAfterSegundos: 0,
    unavailable: false,
  };
}

async function verificarRateLimitUpstash(bucketKey, limite, janelaMs, agora) {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim()?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;

  try {
    const member = `${agora}:${crypto.randomUUID()}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        'EVAL',
        SLIDING_WINDOW_LUA,
        '1',
        bucketKey,
        String(agora),
        String(janelaMs),
        String(limite),
        member,
      ]),
      signal: AbortSignal.timeout(2000),
    });

    if (!res.ok) {
      warnUpstashThrottled('[AUD-05] Upstash REST retornou status inesperado:', res.status);
      return null;
    }

    const data = await res.json();
    const resultado = Array.isArray(data?.result) ? data.result : null;
    if (!resultado || resultado.length < 3) {
      warnUpstashThrottled('[AUD-05] Resposta inválida do Upstash REST:', data?.error || data);
      return null;
    }

    const permitido = Number(resultado[0]) === 1;
    const restante = Math.max(0, Number(resultado[1]) || 0);
    const retryAfterMs = Math.max(0, Number(resultado[2]) || 0);

    return {
      permitido,
      restante,
      retryAfterSegundos: permitido ? 0 : Math.ceil(Math.max(1000, retryAfterMs) / 1000),
      unavailable: false,
    };
  } catch (err) {
    warnUpstashThrottled(
      '[AUD-05] Falha ao consultar Upstash Redis (usando fallback em memória):',
      err?.message || err
    );
    return null;
  }
}

/**
 * Verifica se o cliente (por IP ou por `identificador` explícito) excedeu o limite na janela configurada.
 * @param {Request} request
 * @param {{ chave: string, limite?: number, janelaMs?: number, identificador?: string | null, failClosed?: boolean }} opts
 * @returns {Promise<{ permitido: boolean, restante: number, retryAfterSegundos: number, unavailable: boolean }>}
 */
export async function verificarRateLimit(
  request,
  { chave, limite = 10, janelaMs = 60_000, identificador = null, failClosed = false }
) {
  const agora = Date.now();
  const idClean =
    typeof identificador === 'string' && identificador.trim()
      ? identificador.trim().slice(0, 128)
      : null;

  const bucketKey = idClean
    ? `rl:${chave}:id:${idClean}`
    : `rl:${chave}:ip:${extrairIpCliente(request)}`;

  const resultadoUpstash = await verificarRateLimitUpstash(bucketKey, limite, janelaMs, agora);
  if (resultadoUpstash) {
    return resultadoUpstash;
  }

  if (failClosed && process.env.NODE_ENV === 'production') {
    return {
      permitido: false,
      restante: 0,
      retryAfterSegundos: 30,
      unavailable: true,
    };
  }

  return verificarRateLimitMemoria(bucketKey, limite, janelaMs, agora);
}

function limparAuthFailBucketsExpirados(agora) {
  for (const [k, entry] of authFailBuckets.entries()) {
    if (!entry || entry.expiraEm <= agora) {
      authFailBuckets.delete(k);
    }
  }
  if (authFailBuckets.size > MAX_BUCKETS) {
    const excesso = authFailBuckets.size - MAX_BUCKETS;
    let removidos = 0;
    for (const k of authFailBuckets.keys()) {
      authFailBuckets.delete(k);
      removidos += 1;
      if (removidos >= excesso) break;
    }
  }
}

/**
 * Verifica se um IP atingiu o limite de falhas de autenticação recentes.
 * Indexado estritamente por IP (nunca por token inválido) para evitar flood de chaves no Redis.
 * @param {Request} request
 * @param {{ escopo?: string, limite?: number, janelaSegundos?: number }} opts
 * @returns {Promise<{ bloqueado: boolean, retryAfterSegundos: number }>}
 */
export async function verificarBloqueioFalhasAuthIp(
  request,
  { escopo = 'auth', limite = 30, janelaSegundos = 300 } = {}
) {
  const ip = extrairIpCliente(request);
  const key = `rl:authfail:${escopo}:ip:${ip}`;

  const redisRes = await cacheGetString(key);
  if (redisRes.ok) {
    const count = Number.parseInt(redisRes.value || '0', 10) || 0;
    return {
      bloqueado: count >= limite,
      retryAfterSegundos: count >= limite ? janelaSegundos : 0,
    };
  }

  const agora = Date.now();
  const entry = authFailBuckets.get(key);
  if (!entry || entry.expiraEm <= agora) {
    authFailBuckets.delete(key);
    return { bloqueado: false, retryAfterSegundos: 0 };
  }

  if (entry.count >= limite) {
    return {
      bloqueado: true,
      retryAfterSegundos: Math.max(1, Math.ceil((entry.expiraEm - agora) / 1000)),
    };
  }

  return { bloqueado: false, retryAfterSegundos: 0 };
}

/**
 * Registra uma falha de autenticação (401) para o IP chamador com TTL fixo.
 * @param {Request} request
 * @param {{ escopo?: string, janelaSegundos?: number }} opts
 */
export async function registrarFalhaAuthIp(
  request,
  { escopo = 'auth', janelaSegundos = 300 } = {}
) {
  const ip = extrairIpCliente(request);
  const key = `rl:authfail:${escopo}:ip:${ip}`;

  const redisRes = await cacheIncrWithTtl(key, janelaSegundos);
  if (redisRes.ok) return;

  const agora = Date.now();
  if (authFailBuckets.size > MAX_BUCKETS) {
    limparAuthFailBucketsExpirados(agora);
  }

  const atual = authFailBuckets.get(key);
  if (!atual || atual.expiraEm <= agora) {
    authFailBuckets.set(key, {
      count: 1,
      expiraEm: agora + janelaSegundos * 1000,
    });
    return;
  }

  atual.count += 1;
}
