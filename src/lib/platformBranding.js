import {
  DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  isAllowedBrandingImageUrl,
} from './brandingService';

export { DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION };
export const DEFAULT_FOX_VIDEO_LOGO_URL = `/brand/fox-replay-wordmark.svg?v=${DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION}`;

const CACHE_TTL_MS = 30_000;
const CACHE_KEY = '__foxPlatformBrandingCache';

function getDefaultBranding() {
  return {
    customVideoLogoUrl: null,
    customVideoLogoPath: null,
    videoLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
    defaultLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
    isCustom: false,
    updatedAt: null,
    assetVersion: DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
  };
}

export function invalidatePlatformBrandingCache() {
  if (globalThis[CACHE_KEY]) {
    delete globalThis[CACHE_KEY];
  }
}

/**
 * Obtém a configuração global da logo da Fox Replay usada nos vídeos (preview e download).
 * Faz cache curto em memória (30s) e fallback seguro para a logo padrão caso a tabela
 * `platform_settings` (migração 019) ainda não exista ou não possua logo customizada.
 */
export async function getPlatformBranding(supabaseAdmin, { forceRefresh = false } = {}) {
  const cached = globalThis[CACHE_KEY];
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const fallback = getDefaultBranding();
  if (!supabaseAdmin) {
    return fallback;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .select('value, updated_at')
      .eq('key', 'branding')
      .maybeSingle();

    if (error) {
      // Tabela 019 ainda não aplicada ou erro transitório: retorna padrão sem quebrar fluxo
      if (error.code !== '42P01') {
        console.warn('Aviso ao consultar platform_settings(branding):', error.message || error);
      }
      return fallback;
    }

    const rawUrl =
      typeof data?.value?.video_logo_url === 'string'
        ? data.value.video_logo_url.trim()
        : '';
    const rawPath =
      typeof data?.value?.video_logo_path === 'string'
        ? data.value.video_logo_path.trim()
        : null;

    const validCustomUrl =
      rawUrl && isAllowedBrandingImageUrl(rawUrl) ? rawUrl : null;

    const result = {
      customVideoLogoUrl: validCustomUrl,
      customVideoLogoPath: validCustomUrl ? rawPath : null,
      videoLogoUrl: validCustomUrl || DEFAULT_FOX_VIDEO_LOGO_URL,
      defaultLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
      isCustom: Boolean(validCustomUrl),
      updatedAt: data?.updated_at || null,
      assetVersion: DEFAULT_FOX_VIDEO_LOGO_ASSET_VERSION,
    };

    globalThis[CACHE_KEY] = {
      fetchedAt: Date.now(),
      data: result,
    };

    return result;
  } catch (err) {
    console.warn('Erro inesperado ao ler platform_settings(branding):', err?.message || err);
    return fallback;
  }
}
