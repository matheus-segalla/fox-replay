import { NextResponse, after } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarTotem } from '@/lib/totemAuth';
import { getR2Config, headR2Object } from '@/lib/r2Storage';
import { OVERLAY_LAYOUT_VERSION, ensureArenaBrandingVersion } from '@/lib/brandingService';
import { getPlatformBranding } from '@/lib/platformBranding';
import { enqueueAutoPrerender } from '@/lib/exportQueue';
import { verificarRateLimit } from '@/lib/rateLimit';
import {
  MIN_VIDEO_BYTES,
  MAX_VIDEO_BYTES,
  MIN_THUMB_BYTES,
  MAX_THUMB_BYTES,
  ALLOWED_VIDEO_MIME_TYPES,
  ALLOWED_THUMB_MIME_TYPES,
  normalizarContentType,
} from '@/lib/uploadLimits';

async function headSupabaseObject(supabaseAdmin, objectKey) {
  const cleanKey = String(objectKey || '').replace(/^\/+/, '');
  if (!cleanKey) return { exists: false, contentLength: 0, contentType: null };

  const { data, error } = await supabaseAdmin.storage.from('replays').info(cleanKey);
  if (error || !data) {
    return { exists: false, contentLength: 0, contentType: null };
  }

  return {
    exists: true,
    contentLength: Number(data.size ?? data.metadata?.size ?? 0),
    contentType: data.contentType || data.content_type || data.metadata?.mimetype || null,
  };
}

/**
 * POST /api/totem/replays
 * Arquitetura `both_on_demand`:
 * - Confirma existência, tamanho e Content-Type do objeto original no storage (R2 ou Supabase) antes de publicar;
 * - Associa a versão vigente da identidade visual (`arena_branding_versions`);
 * - Publica imediatamente o replay (`status = 'ready'`) sem enfileirar FFmpeg obrigatório.
 */
export async function POST(request) {
  try {
    const { dispositivo, errorResponse } = await autenticarTotem(request, {
      exigirArenaAtiva: true,
      preAuthChave: 'totem_replays_ip',
      preAuthLimite: 120,
    });
    if (errorResponse) return errorResponse;

    const rl = await verificarRateLimit(request, {
      chave: 'totem_replays_post',
      identificador: dispositivo.id,
      limite: 20,
      janelaMs: 60_000,
    });
    if (!rl.permitido) {
      return NextResponse.json(
        { error: 'Muitas solicitações de registro de replay. Aguarde um instante.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
      );
    }

    const body = await request.json().catch(() => null);
    const videoUrl = typeof body?.video_url === 'string' ? body.video_url.trim() : '';
    const thumbnailUrl =
      typeof body?.thumbnail_url === 'string' ? body.thumbnail_url.trim() : null;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prefixoSupabase = `${supabaseUrl}/storage/v1/object/public/replays/`;
    const r2Cfg = getR2Config();
    const prefixoR2 = r2Cfg ? `${r2Cfg.publicUrl}/` : null;

    let prefixoUsado = null;
    let provedor = null;
    if (videoUrl.startsWith(prefixoSupabase)) {
      prefixoUsado = prefixoSupabase;
      provedor = 'supabase';
    } else if (prefixoR2 && videoUrl.startsWith(prefixoR2)) {
      prefixoUsado = prefixoR2;
      provedor = 'r2';
    }

    const caminhoRelativo = prefixoUsado ? videoUrl.slice(prefixoUsado.length) : '';
    const ehRaw = caminhoRelativo.startsWith(`raw/${dispositivo.quadra_id}/`);
    const ehLegacy = caminhoRelativo.startsWith(`${dispositivo.quadra_id}/`);

    if (
      !videoUrl ||
      !prefixoUsado ||
      (!ehRaw && !ehLegacy) ||
      videoUrl.includes('..') ||
      !/\.mp4$/i.test(videoUrl)
    ) {
      return NextResponse.json(
        { error: 'URL de vídeo inválida ou fora do escopo autorizado da quadra.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // Confirma existência, tamanho (50 KB - 100 MB) e Content-Type antes de publicar o replay
    const headVideo =
      provedor === 'r2'
        ? await headR2Object(caminhoRelativo)
        : await headSupabaseObject(supabaseAdmin, caminhoRelativo);

    if (
      !headVideo.exists ||
      headVideo.contentLength < MIN_VIDEO_BYTES ||
      headVideo.contentLength > MAX_VIDEO_BYTES ||
      !ALLOWED_VIDEO_MIME_TYPES.has(normalizarContentType(headVideo.contentType))
    ) {
      return NextResponse.json(
        {
          error:
            'Upload de vídeo inválido, ausente, fora do limite (50 KB a 100 MB) ou Content-Type não permitido.',
        },
        { status: 422 }
      );
    }

    let thumbValidada = null;
    if (thumbnailUrl) {
      let thumbPrefixo = null;
      let thumbProvedor = null;
      if (thumbnailUrl.startsWith(prefixoSupabase)) {
        thumbPrefixo = prefixoSupabase;
        thumbProvedor = 'supabase';
      } else if (prefixoR2 && thumbnailUrl.startsWith(prefixoR2)) {
        thumbPrefixo = prefixoR2;
        thumbProvedor = 'r2';
      }

      const thumbRel = thumbPrefixo ? thumbnailUrl.slice(thumbPrefixo.length) : '';
      if (
        !thumbPrefixo ||
        !thumbRel.startsWith(`${dispositivo.quadra_id}/`) ||
        thumbnailUrl.includes('..') ||
        !/\.(jpg|jpeg|webp|png)$/i.test(thumbnailUrl)
      ) {
        return NextResponse.json(
          { error: 'URL de thumbnail inválida.' },
          { status: 400 }
        );
      }

      const headThumb =
        thumbProvedor === 'r2'
          ? await headR2Object(thumbRel)
          : await headSupabaseObject(supabaseAdmin, thumbRel);

      if (
        !headThumb.exists ||
        headThumb.contentLength < MIN_THUMB_BYTES ||
        headThumb.contentLength > MAX_THUMB_BYTES ||
        !ALLOWED_THUMB_MIME_TYPES.has(normalizarContentType(headThumb.contentType))
      ) {
        return NextResponse.json(
          {
            error:
              'Thumbnail ausente, fora do limite de 2 MB ou com Content-Type inválido.',
          },
          { status: 422 }
        );
      }

      thumbValidada = thumbnailUrl;
    }

    const arenaId = dispositivo.quadras?.arena_id || null;
    const platformBranding = await getPlatformBranding(supabaseAdmin);
    const activeFoxLogoUrl = platformBranding.customVideoLogoUrl || null;

    let brandingSnapshot = {
      arena_nome: 'Arena Parceira',
      arena_logo_url: null,
      fox_logo_url: activeFoxLogoUrl,
      patrocinadores: [],
      overlay_layout_version: OVERLAY_LAYOUT_VERSION,
    };
    let brandingVersionId = null;
    let overlayKey = null;

    if (arenaId) {
      let { data: arenaData, error: errArena } = await supabaseAdmin
        .from('arenas')
        .select('id, nome, logo_url, logo_video_url, patrocinadores')
        .eq('id', arenaId)
        .maybeSingle();

      if (errArena && errArena.code === '42703') {
        const fallbackArena = await supabaseAdmin
          .from('arenas')
          .select('id, nome, logo_url, patrocinadores')
          .eq('id', arenaId)
          .maybeSingle();
        arenaData = fallbackArena.data;
      }

      if (arenaData) {
        const arenaVideoLogoUrl = arenaData.logo_video_url || arenaData.logo_url || null;
        brandingSnapshot = {
          arena_nome: arenaData.nome || 'Arena Parceira',
          arena_logo_url: arenaVideoLogoUrl,
          fox_logo_url: activeFoxLogoUrl,
          patrocinadores: Array.isArray(arenaData.patrocinadores)
            ? arenaData.patrocinadores.filter((p) => p && p.ativo !== false)
            : [],
          overlay_layout_version: OVERLAY_LAYOUT_VERSION,
        };

        const versionRow = await ensureArenaBrandingVersion(supabaseAdmin, arenaData, {
          foxLogoUrl: activeFoxLogoUrl,
        }).catch(
          (err) => {
            console.warn('Aviso ao versionar branding da arena:', err?.message || err);
            return null;
          }
        );
        brandingVersionId = versionRow?.id || null;
        overlayKey = versionRow?.overlay_key || null;
      }
    }

    const rawKey = provedor === 'r2' ? caminhoRelativo : null;

    const payloadReplayV6 = {
      quadra_id: dispositivo.quadra_id,
      video_url: videoUrl,
      raw_video_url: videoUrl,
      raw_key: rawKey,
      thumbnail_url: thumbValidada,
      status: 'ready',
      branding_snapshot: brandingSnapshot,
      branding_version_id: brandingVersionId,
    };

    let { data, error } = await supabaseAdmin
      .from('replays')
      .insert([payloadReplayV6])
      .select('id, quadra_id, video_url, raw_key, branding_version_id, thumbnail_url, status, criado_em')
      .single();

    // Fallback seguro caso a migração V6 ainda não tenha sido aplicada
    if (error && error.code === '42703') {
      const fallbackV5 = await supabaseAdmin
        .from('replays')
        .insert([
          {
            quadra_id: dispositivo.quadra_id,
            video_url: videoUrl,
            raw_video_url: videoUrl,
            thumbnail_url: thumbValidada,
            status: 'ready',
            branding_snapshot: brandingSnapshot,
          },
        ])
        .select('id, quadra_id, video_url, thumbnail_url, status, criado_em')
        .single();
      data = fallbackV5.data;
      error = fallbackV5.error;
    }

    if (error) {
      console.error('Erro ao inserir replay:', error);
      return NextResponse.json(
        { error: 'Falha ao registrar replay no banco.' },
        { status: 500 }
      );
    }

    if (data?.id && rawKey) {
      after(async () => {
        await enqueueAutoPrerender({
          supabaseAdmin,
          replayId: data.id,
          quadraId: dispositivo.quadra_id,
          arenaId,
          r2Key: rawKey,
          brandingVersionId,
          overlayKey,
          brandingSnapshot,
        });
      });
    }

    return NextResponse.json(data, { status: 201 });
  } catch (err) {
    console.error('Erro em POST /api/totem/replays:', err);
    return NextResponse.json(
      { error: 'Erro interno ao registrar replay.' },
      { status: 500 }
    );
  }
}
