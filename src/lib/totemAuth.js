import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from './supabaseAdmin';

/**
 * Gera hash SHA-256 hexadecimal do token de dispositivo.
 */
export function hashTokenDispositivo(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

/**
 * Extrai sufixo curto (8 caracteres finais) para identificação visual no NOC.
 */
export function extrairSufixoToken(token) {
  const str = String(token || '');
  return str.length >= 8 ? str.slice(-8) : str;
}

/**
 * Comparação em tempo constante para segredos/tokens (previne timing attacks).
 */
export function compararSeguro(valorA, valorB) {
  if (typeof valorA !== 'string' || typeof valorB !== 'string') return false;
  const bufA = Buffer.from(valorA, 'utf8');
  const bufB = Buffer.from(valorB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Autentica uma requisição vinda de um totem físico pelo cabeçalho
 * `Authorization: Bearer <token_autenticacao>`, validando por hash SHA-256
 * (com fallback transitório para tokens legados em texto claro).
 */
export async function autenticarTotem(request, { exigirArenaAtiva = false } = {}) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      dispositivo: null,
      errorResponse: NextResponse.json(
        { error: 'Token de autenticação do totem ausente.' },
        { status: 401 }
      ),
    };
  }

  const token = authHeader.slice(7).trim();
  if (token.length < 16) {
    return {
      dispositivo: null,
      errorResponse: NextResponse.json(
        { error: 'Token de autenticação inválido.' },
        { status: 401 }
      ),
    };
  }

  const supabaseAdmin = getSupabaseAdmin();
  const tokenHash = hashTokenDispositivo(token);

  let dispositivo = null;
  let error = null;
  let autenticadoPorHash = false;

  // 1. Consulta preferencial por token_hash (SHA-256)
  const resHash = await supabaseAdmin
    .from('dispositivos')
    .select('id, quadra_id, token_hash, camera_url, quadras(arena_id, arenas(id, ativa))')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!resHash.error && resHash.data && compararSeguro(resHash.data.token_hash || '', tokenHash)) {
    dispositivo = resHash.data;
    autenticadoPorHash = true;
  } else {
    error = resHash.error;
  }

  // 2. Fallback transitório para registros legados (pré-011) ainda em texto claro
  if (!autenticadoPorHash) {
    let resLegacy = await supabaseAdmin
      .from('dispositivos')
      .select('id, quadra_id, token_autenticacao, camera_url, quadras(arena_id, arenas(id, ativa))')
      .eq('token_autenticacao', token)
      .maybeSingle();

    if (
      resLegacy.error &&
      (resLegacy.error.code === '42703' || String(resLegacy.error.message || '').includes('ativa'))
    ) {
      resLegacy = await supabaseAdmin
        .from('dispositivos')
        .select('id, quadra_id, token_autenticacao, camera_url, quadras(arena_id, arenas(id))')
        .eq('token_autenticacao', token)
        .maybeSingle();
    }

    if (
      !resLegacy.error &&
      resLegacy.data &&
      compararSeguro(resLegacy.data.token_autenticacao || '', token)
    ) {
      dispositivo = resLegacy.data;
      error = null;
    } else if (!dispositivo) {
      error = resLegacy.error || error;
    }
  }

  if (error || !dispositivo) {
    return {
      dispositivo: null,
      errorResponse: NextResponse.json(
        { error: 'Dispositivo não autorizado.' },
        { status: 401 }
      ),
    };
  }

  const arenaAtiva = dispositivo.quadras?.arenas?.ativa !== false;
  if (exigirArenaAtiva && !arenaAtiva) {
    return {
      dispositivo: null,
      errorResponse: NextResponse.json(
        { error: 'Arena temporariamente pausada. Novos uploads suspensos.' },
        { status: 403 }
      ),
    };
  }

  return {
    dispositivo: {
      id: dispositivo.id,
      quadra_id: dispositivo.quadra_id,
      camera_url: dispositivo.camera_url || null,
      quadras: dispositivo.quadras || null,
      arena_id: dispositivo.quadras?.arena_id || dispositivo.quadras?.arenas?.id || null,
      arena_ativa: arenaAtiva,
    },
    errorResponse: null,
  };
}
