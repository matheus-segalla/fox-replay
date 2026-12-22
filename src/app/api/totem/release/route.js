import { NextResponse } from 'next/server';
import { autenticarTotem } from '@/lib/totemAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { getTotemRelease } from '@/lib/totemRelease';

export const runtime = 'nodejs';

/**
 * GET /api/totem/release
 * Entrega o pacote oficial (totem_fox.py + display.html) com SHA-256 para
 * atualização OTA autenticada pelo token do totem.
 */
export async function GET(request) {
  try {
    const { dispositivo, errorResponse } = await autenticarTotem(request, {
      preAuthChave: 'totem_release_ip',
      preAuthLimite: 60,
    });
    if (errorResponse) return errorResponse;

    const rl = await verificarRateLimit(request, {
      chave: 'totem_release_get',
      identificador: dispositivo.id,
      limite: 10,
      janelaMs: 60_000,
    });
    if (!rl.permitido) {
      return NextResponse.json(
        { error: 'Muitas requisições de atualização. Aguarde um instante.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
      );
    }

    const { searchParams } = new URL(request.url);
    const apenasMeta = searchParams.get('meta') === '1';
    const release = getTotemRelease({ incluirConteudo: !apenasMeta });

    return NextResponse.json(release, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error('Erro em GET /api/totem/release:', err);
    return NextResponse.json(
      { error: 'Falha ao obter pacote de atualização do totem.' },
      { status: 500 }
    );
  }
}
