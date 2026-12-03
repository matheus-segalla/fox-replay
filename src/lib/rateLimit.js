/**
 * Rate Limiter leve em memória (janela deslizante) para proteção de rotas públicas.
 * Inclui limpeza periódica automática e teto de buckets para evitar exaustão de memória.
 */

const buckets = new Map();
const MAX_BUCKETS = 5000;
let ultimoExpurgo = Date.now();

function extrairIpCliente(request) {
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) {
    const primeiro = vercelIp.split(',')[0]?.trim();
    if (primeiro) return primeiro;
  }

  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const partes = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (partes.length > 0) return partes[partes.length - 1];
  }

  return 'unknown';
}

function limparBucketsExpirados(agora, janelaMs) {
  for (const [k, registros] of buckets.entries()) {
    const ativos = registros.filter((ts) => agora - ts < janelaMs);
    if (ativos.length === 0) {
      buckets.delete(k);
    } else {
      buckets.set(k, ativos);
    }
  }
  ultimoExpurgo = agora;
}

/**
 * Verifica se o IP cliente excedeu o limite na janela configurada.
 * @param {Request} request
 * @param {{ chave: string, limite: number, janelaMs: number }} opts
 * @returns {{ permitido: boolean, restante: number, retryAfterSegundos: number }}
 */
export function verificarRateLimit(request, { chave, limite = 10, janelaMs = 60_000 }) {
  const agora = Date.now();

  if (agora - ultimoExpurgo > 5 * 60_000 || buckets.size > MAX_BUCKETS) {
    limparBucketsExpirados(agora, janelaMs);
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

  const ip = extrairIpCliente(request);
  const bucketKey = `${chave}:${ip}`;
  const registros = buckets.get(bucketKey) || [];
  const recentes = registros.filter((ts) => agora - ts < janelaMs);

  if (recentes.length >= limite) {
    const maisAntigo = recentes[0] || agora;
    const retryAfterMs = Math.max(1000, janelaMs - (agora - maisAntigo));
    buckets.set(bucketKey, recentes);
    return {
      permitido: false,
      restante: 0,
      retryAfterSegundos: Math.ceil(retryAfterMs / 1000),
    };
  }

  recentes.push(agora);
  buckets.set(bucketKey, recentes);

  return {
    permitido: true,
    restante: Math.max(0, limite - recentes.length),
    retryAfterSegundos: 0,
  };
}
