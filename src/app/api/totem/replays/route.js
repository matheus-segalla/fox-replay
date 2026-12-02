import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarTotem } from '@/lib/totemAuth';
import { getR2Config } from '@/lib/r2Storage';

/**
 * POST /api/totem/replays
 * Registra um replay já enviado para o bucket oficial `replays`,
 * vinculando-o exclusivamente à quadra do totem autenticado.
 */
export async function POST(request) {
  try {
    const { dispositivo, errorResponse } = await autenticarTotem(request, {
      exigirArenaAtiva: true,
    });
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => null);
    const videoUrl = typeof body?.video_url === 'string' ? body.video_url.trim() : '';
    const thumbnailUrl =
      typeof body?.thumbnail_url === 'string' ? body.thumbnail_url.trim() : null;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prefixoSupabase = `${supabaseUrl}/storage/v1/object/public/replays/`;
    const r2Cfg = getR2Config();
    const prefixoR2 = r2Cfg ? `${r2Cfg.publicUrl}/` : null;

    let prefixoUsado = null;
    if (videoUrl.startsWith(prefixoSupabase)) {
      prefixoUsado = prefixoSupabase;
    } else if (prefixoR2 && videoUrl.startsWith(prefixoR2)) {
      prefixoUsado = prefixoR2;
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

    let thumbValidada = null;
    if (thumbnailUrl) {
      const thumbPrefixo = thumbnailUrl.startsWith(prefixoSupabase)
        ? prefixoSupabase
        : prefixoR2 && thumbnailUrl.startsWith(prefixoR2)
        ? prefixoR2
        : null;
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
      thumbValidada = thumbnailUrl;
    }

    const supabaseAdmin = getSupabaseAdmin();
    const arenaId = dispositivo.quadras?.arena_id || null;

    // Captura snapshot imutável de branding da arena no instante da gravação
    let brandingSnapshot = {
      arena_nome: 'Arena Parceira',
      arena_logo_url: null,
      patrocinadores: [],
    };

    if (arenaId) {
      const { data: arenaData } = await supabaseAdmin
        .from('arenas')
        .select('nome, logo_url, patrocinadores')
        .eq('id', arenaId)
        .maybeSingle();

      if (arenaData) {
        brandingSnapshot = {
          arena_nome: arenaData.nome || 'Arena Parceira',
          arena_logo_url: arenaData.logo_url || null,
          patrocinadores: Array.isArray(arenaData.patrocinadores)
            ? arenaData.patrocinadores.filter((p) => p && p.ativo !== false)
            : [],
        };
      }
    }

    const usarWorker = ehRaw && process.env.VIDEO_WORKER_ENABLED === 'true';
    const payloadReplayV5 = usarWorker
      ? {
          quadra_id: dispositivo.quadra_id,
          video_url: videoUrl,
          raw_video_url: videoUrl,
          thumbnail_url: thumbValidada,
          status: 'captured',
          branding_snapshot: brandingSnapshot,
        }
      : {
          quadra_id: dispositivo.quadra_id,
          video_url: videoUrl,
          thumbnail_url: thumbValidada,
          status: 'ready',
          branding_snapshot: brandingSnapshot,
        };

    let { data, error } = await supabaseAdmin
      .from('replays')
      .insert([payloadReplayV5])
      .select('id, quadra_id, video_url, thumbnail_url, status, criado_em')
      .single();

    // Fallback seguro caso a migração V5 ainda não tenha sido aplicada no banco
    if (error && error.code === '42703') {
      const fallback = await supabaseAdmin
        .from('replays')
        .insert([
          {
            quadra_id: dispositivo.quadra_id,
            video_url: videoUrl,
            thumbnail_url: thumbValidada,
          },
        ])
        .select('id, quadra_id, video_url, thumbnail_url, criado_em')
        .single();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      console.error('Erro ao inserir replay:', error);
      return NextResponse.json(
        { error: 'Falha ao registrar replay no banco.' },
        { status: 500 }
      );
    }

    // Enfileira processamento no worker FFmpeg apenas quando VIDEO_WORKER_ENABLED=true
    if (usarWorker && data?.id) {
      const rawPath = caminhoRelativo;
      const nomeArquivo = rawPath.split('/').pop();
      const finalPath = `final/${dispositivo.quadra_id}/${nomeArquivo}`;

      const { error: erroJob } = await supabaseAdmin.from('video_jobs').insert([
        {
          replay_id: data.id,
          arena_id: arenaId,
          quadra_id: dispositivo.quadra_id,
          dispositivo_id: dispositivo.id,
          raw_path: rawPath,
          final_path: finalPath,
          branding_snapshot: brandingSnapshot,
          status: 'pending',
        },
      ]);

      if (erroJob && erroJob.code !== '42P01') {
        console.error('Erro ao enfileirar video_job:', erroJob);
        // Não falha o POST do totem se o replay já foi salvo; marca erro para diagnóstico
        await supabaseAdmin
          .from('replays')
          .update({ erro_processamento: 'Falha ao enfileirar job de vídeo.' })
          .eq('id', data.id);
      }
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
