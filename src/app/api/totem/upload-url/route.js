import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarTotem } from '@/lib/totemAuth';
import { createR2SignedUploadUrl, isR2Configured } from '@/lib/r2Storage';
import { verificarRateLimit } from '@/lib/rateLimit';
import {
  MIN_VIDEO_BYTES,
  MAX_VIDEO_BYTES,
  MIN_THUMB_BYTES,
  MAX_THUMB_BYTES,
  validarTamanhoEsperado,
} from '@/lib/uploadLimits';

/**
 * POST /api/totem/upload-url
 * Autentica o totem via Bearer token e gera URLs assinadas de curta duração
 * para upload direto do vídeo MP4 e thumbnail JPG no bucket `replays`.
 */
export async function POST(request) {
  try {
    const { dispositivo, errorResponse } = await autenticarTotem(request, {
      exigirArenaAtiva: true,
      preAuthChave: 'totem_upload_ip',
      preAuthLimite: 120,
    });
    if (errorResponse) return errorResponse;

    const rl = await verificarRateLimit(request, {
      chave: 'totem_upload_url',
      identificador: dispositivo.id,
      limite: 20,
      janelaMs: 60_000,
    });
    if (!rl.permitido) {
      return NextResponse.json(
        { error: 'Muitas solicitações de URL de upload. Aguarde um instante.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
      );
    }

    let incluirThumbnail = true;
    let videoSizeRaw;
    let thumbSizeRaw;
    try {
      const body = await request.json();
      if (typeof body?.incluirThumbnail === 'boolean') {
        incluirThumbnail = body.incluirThumbnail;
      }
      videoSizeRaw = body?.video_size_bytes ?? body?.videoSizeBytes;
      thumbSizeRaw = body?.thumbnail_size_bytes ?? body?.thumbnailSizeBytes;
    } catch {
      // Corpo vazio é permitido
    }

    const videoSize = validarTamanhoEsperado(videoSizeRaw, {
      min: MIN_VIDEO_BYTES,
      max: MAX_VIDEO_BYTES,
    });
    if (!videoSize.valido) {
      return NextResponse.json(
        { error: 'Tamanho de vídeo inválido. Permitido entre 50 KB e 100 MB.' },
        { status: 400 }
      );
    }
    if (videoSize.ausente) {
      console.warn('[AUD-04] Totem legado solicitou upload-url sem video_size_bytes:', {
        dispositivoId: dispositivo.id,
      });
    }

    let thumbSize = { ausente: true, valido: true, bytes: null };
    if (incluirThumbnail) {
      thumbSize = validarTamanhoEsperado(thumbSizeRaw, {
        min: MIN_THUMB_BYTES,
        max: MAX_THUMB_BYTES,
      });
      if (!thumbSize.valido) {
        return NextResponse.json(
          { error: 'Tamanho de thumbnail inválido. Máximo permitido: 2 MB.' },
          { status: 400 }
        );
      }
      if (thumbSize.ausente) {
        console.warn('[AUD-04] Totem legado solicitou upload-url sem thumbnail_size_bytes:', {
          dispositivoId: dispositivo.id,
        });
      }
    }

    const baseNome = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const videoPath = `raw/${dispositivo.quadra_id}/${baseNome}.mp4`;
    const thumbPath = `${dispositivo.quadra_id}/${baseNome}.jpg`;

    if (isR2Configured()) {
      const videoR2 = await createR2SignedUploadUrl(videoPath, 'video/mp4', videoSize.bytes);
      const thumbR2 = incluirThumbnail
        ? await createR2SignedUploadUrl(thumbPath, 'image/jpeg', thumbSize.bytes)
        : null;

      return NextResponse.json({
        provider: 'r2',
        video: videoR2,
        thumbnail: thumbR2,
      });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

    const { data: videoUpload, error: errVideo } = await supabaseAdmin.storage
      .from('replays')
      .createSignedUploadUrl(videoPath);

    if (errVideo || !videoUpload) {
      console.error('Erro ao gerar Signed Upload URL de vídeo:', errVideo);
      return NextResponse.json(
        { error: 'Não foi possível autorizar o upload do vídeo.' },
        { status: 500 }
      );
    }

    const resposta = {
      provider: 'supabase',
      video: {
        path: videoPath,
        token: videoUpload.token,
        signedUrl: videoUpload.signedUrl,
        publicUrl: `${supabaseUrl}/storage/v1/object/public/replays/${videoPath}`,
        provider: 'supabase',
      },
      thumbnail: null,
    };

    if (incluirThumbnail) {
      const { data: thumbUpload, error: errThumb } = await supabaseAdmin.storage
        .from('replays')
        .createSignedUploadUrl(thumbPath);

      if (!errThumb && thumbUpload) {
        resposta.thumbnail = {
          path: thumbPath,
          token: thumbUpload.token,
          signedUrl: thumbUpload.signedUrl,
          publicUrl: `${supabaseUrl}/storage/v1/object/public/replays/${thumbPath}`,
          provider: 'supabase',
        };
      }
    }

    return NextResponse.json(resposta);
  } catch (err) {
    console.error('Erro em POST /api/totem/upload-url:', err);
    return NextResponse.json(
      { error: 'Erro interno ao autorizar upload.' },
      { status: 500 }
    );
  }
}
