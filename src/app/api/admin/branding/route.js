import sharp from 'sharp';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  validarOrigemMutacaoAdmin,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
} from '@/lib/adminRouteAuth';
import {
  DEFAULT_FOX_VIDEO_LOGO_URL,
  getPlatformBranding,
  invalidatePlatformBrandingCache,
} from '@/lib/platformBranding';
import { verificarRateLimit } from '@/lib/rateLimit';

const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5 MB
const MIN_LOGO_BYTES = 100;
const MAX_DIMENSION_PX = 4096;
const MIN_DIMENSION_PX = 32;

const ALLOWED_MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const SHARP_FORMAT_TO_MIME = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

async function removerArquivoAnterior(supabaseAdmin, previousPath) {
  if (!previousPath || typeof previousPath !== 'string') return;
  if (!previousPath.startsWith('platform/fox-video-logo_')) return;
  try {
    await supabaseAdmin.storage.from('midia-arenas').remove([previousPath]);
  } catch {
    // Limpeza best-effort
  }
}

/**
 * GET /api/admin/branding
 * Consulta a configuração atual da logo da Fox Replay nos vídeos (NOC Super Admin).
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_branding_get',
    identificador: user.id,
    limite: 60,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const branding = await getPlatformBranding(supabaseAdmin, { forceRefresh: true });

    return jsonAdminNoStore({
      videoLogoUrl: branding.videoLogoUrl,
      defaultLogoUrl: branding.defaultLogoUrl,
      isCustom: branding.isCustom,
      updatedAt: branding.updatedAt,
      assetVersion: branding.assetVersion,
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/branding:', err);
    return jsonAdminNoStore(
      { error: 'Falha ao carregar configuração de marca.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/branding
 * Faz upload de uma nova imagem (PNG, JPG ou WebP até 5 MB) para substituir a logo da Fox Replay
 * exibida no topo dos vídeos (preview e download).
 */
export async function POST(request) {
  const csrfErr = validarOrigemMutacaoAdmin(request);
  if (csrfErr) return csrfErr;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_branding_post',
    identificador: user.id,
    limite: 15,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas alterações seguidas. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const formData = await request.formData().catch(() => null);
    const arquivo = formData?.get('file');

    if (!arquivo || typeof arquivo === 'string' || typeof arquivo.arrayBuffer !== 'function') {
      return jsonAdminNoStore(
        { error: 'Envie um arquivo de imagem no campo "file".' },
        { status: 400 }
      );
    }

    const declaredMime = String(arquivo.type || '').toLowerCase().trim();
    if (!ALLOWED_MIME_EXT[declaredMime]) {
      return jsonAdminNoStore(
        { error: 'Formato inválido. Use PNG, JPG ou WebP.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    if (buffer.byteLength < MIN_LOGO_BYTES || buffer.byteLength > MAX_LOGO_BYTES) {
      return jsonAdminNoStore(
        { error: 'Tamanho de imagem inválido. O limite máximo é 5 MB.' },
        { status: 400 }
      );
    }

    let meta;
    try {
      meta = await sharp(buffer).metadata();
    } catch {
      return jsonAdminNoStore(
        { error: 'O arquivo enviado não é uma imagem válida.' },
        { status: 400 }
      );
    }

    const detectedMime = SHARP_FORMAT_TO_MIME[meta?.format || ''];
    if (!detectedMime) {
      return jsonAdminNoStore(
        { error: 'Formato de imagem não suportado. Use PNG, JPG ou WebP.' },
        { status: 400 }
      );
    }

    if (
      !meta.width ||
      !meta.height ||
      meta.width < MIN_DIMENSION_PX ||
      meta.height < MIN_DIMENSION_PX ||
      meta.width > MAX_DIMENSION_PX ||
      meta.height > MAX_DIMENSION_PX
    ) {
      return jsonAdminNoStore(
        {
          error: `Dimensões inválidas (${meta.width || 0}×${meta.height || 0}). Use entre ${MIN_DIMENSION_PX}px e ${MAX_DIMENSION_PX}px.`,
        },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();
    const brandingAtual = await getPlatformBranding(supabaseAdmin, { forceRefresh: true });

    const ext = ALLOWED_MIME_EXT[detectedMime];
    const storagePath = `platform/fox-video-logo_${Date.now()}.${ext}`;

    const { error: errUpload } = await supabaseAdmin.storage
      .from('midia-arenas')
      .upload(storagePath, buffer, {
        contentType: detectedMime,
        cacheControl: '31536000',
        upsert: false,
      });

    if (errUpload) {
      console.error('Erro no upload da logo da plataforma:', errUpload);
      return jsonAdminNoStore(
        { error: 'Falha ao enviar imagem para o armazenamento.' },
        { status: 500 }
      );
    }

    const { data: pubData } = supabaseAdmin.storage
      .from('midia-arenas')
      .getPublicUrl(storagePath);
    const publicUrl = pubData?.publicUrl;

    if (!publicUrl) {
      await removerArquivoAnterior(supabaseAdmin, storagePath);
      return jsonAdminNoStore(
        { error: 'Não foi possível gerar a URL pública da imagem.' },
        { status: 500 }
      );
    }

    const nowIso = new Date().toISOString();
    const { error: errDb } = await supabaseAdmin
      .from('platform_settings')
      .upsert(
        [
          {
            key: 'branding',
            value: {
              video_logo_url: publicUrl,
              video_logo_path: storagePath,
            },
            updated_at: nowIso,
            updated_by: user.id,
          },
        ],
        { onConflict: 'key' }
      );

    if (errDb) {
      await removerArquivoAnterior(supabaseAdmin, storagePath);
      if (errDb.code === '42P01') {
        return jsonAdminNoStore(
          {
            error:
              'Tabela platform_settings não encontrada. Execute a migração SQL 019 no Supabase.',
          },
          { status: 500 }
        );
      }
      console.error('Erro ao salvar platform_settings(branding):', errDb);
      return jsonAdminNoStore(
        { error: 'Falha ao salvar a nova logo no banco de dados.' },
        { status: 500 }
      );
    }

    invalidatePlatformBrandingCache();
    await removerArquivoAnterior(supabaseAdmin, brandingAtual.customVideoLogoPath);

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: 'branding.video_logo.updated',
      targetType: 'platform_settings',
      targetId: 'branding',
      metadata: {
        storage_path: storagePath,
        mime: detectedMime,
        width: meta.width,
        height: meta.height,
        bytes: buffer.byteLength,
      },
    });

    return jsonAdminNoStore({
      ok: true,
      videoLogoUrl: publicUrl,
      defaultLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
      isCustom: true,
      updatedAt: nowIso,
    });
  } catch (err) {
    console.error('Erro em POST /api/admin/branding:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao atualizar logo da marca.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/branding
 * Restaura a logo padrão da Fox Replay nos vídeos (preview e download).
 */
export async function DELETE(request) {
  const csrfErr = validarOrigemMutacaoAdmin(request);
  if (csrfErr) return csrfErr;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_branding_delete',
    identificador: user.id,
    limite: 15,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas alterações seguidas. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const brandingAtual = await getPlatformBranding(supabaseAdmin, { forceRefresh: true });

    const nowIso = new Date().toISOString();
    const { error: errDb } = await supabaseAdmin
      .from('platform_settings')
      .upsert(
        [
          {
            key: 'branding',
            value: {
              video_logo_url: null,
              video_logo_path: null,
            },
            updated_at: nowIso,
            updated_by: user.id,
          },
        ],
        { onConflict: 'key' }
      );

    if (errDb) {
      if (errDb.code === '42P01') {
        return jsonAdminNoStore(
          {
            error:
              'Tabela platform_settings não encontrada. Execute a migração SQL 019 no Supabase.',
          },
          { status: 500 }
        );
      }
      console.error('Erro ao restaurar platform_settings(branding):', errDb);
      return jsonAdminNoStore(
        { error: 'Falha ao restaurar a logo padrão no banco de dados.' },
        { status: 500 }
      );
    }

    invalidatePlatformBrandingCache();
    await removerArquivoAnterior(supabaseAdmin, brandingAtual.customVideoLogoPath);

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: 'branding.video_logo.reset',
      targetType: 'platform_settings',
      targetId: 'branding',
      metadata: {
        previous_path: brandingAtual.customVideoLogoPath || null,
      },
    });

    return jsonAdminNoStore({
      ok: true,
      videoLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
      defaultLogoUrl: DEFAULT_FOX_VIDEO_LOGO_URL,
      isCustom: false,
      updatedAt: nowIso,
    });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/branding:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao restaurar logo padrão.' },
      { status: 500 }
    );
  }
}
