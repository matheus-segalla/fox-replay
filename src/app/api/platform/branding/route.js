import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { getPlatformBranding } from '@/lib/platformBranding';

/**
 * GET /api/platform/branding
 * Retorna a URL pública ativa da logo da Fox Replay exibida nos vídeos (preview e download).
 */
export async function GET() {
  try {
    const supabaseAdmin = getSupabaseAdmin();
    const branding = await getPlatformBranding(supabaseAdmin);

    return NextResponse.json(
      {
        videoLogoUrl: branding.videoLogoUrl,
        defaultLogoUrl: branding.defaultLogoUrl,
        isCustom: branding.isCustom,
        updatedAt: branding.updatedAt,
        assetVersion: branding.assetVersion,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
        },
      }
    );
  } catch (err) {
    console.error('Erro em GET /api/platform/branding:', err);
    return NextResponse.json(
      { error: 'Não foi possível carregar as configurações de marca.' },
      { status: 500 }
    );
  }
}
