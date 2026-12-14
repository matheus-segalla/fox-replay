import { cache } from 'react';
import { createClient } from '@supabase/supabase-js';
import { cacheGetJson, cacheSetJson } from '@/lib/redisCache';
import ArenaClient from './ArenaClient';

const TAMANHO_PAGINA_INICIAL = 12;

function getHojeBrasiliaYmd() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

function getSupabasePublicoServidor() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false },
  });
}

const buscarDadosIniciaisArena = cache(async (arenaId) => {
  const initialDateStr = getHojeBrasiliaYmd();
  const vazio = {
    arena: null,
    quadras: [],
    replays: [],
    totalReplays: 0,
    initialDateStr,
  };

  if (!arenaId) return vazio;
  const supabaseServer = getSupabasePublicoServidor();
  if (!supabaseServer) return vazio;

  try {
    const cacheKey = `cache:arena:${arenaId}:meta`;
    const cachedMeta = await cacheGetJson(cacheKey);
    let arena = cachedMeta?.arena || null;
    let quadras = Array.isArray(cachedMeta?.quadras) ? cachedMeta.quadras : null;

    if (!arena || !quadras) {
      let resArena = await supabaseServer
        .from('public_arenas')
        .select('id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores')
        .eq('id', arenaId)
        .maybeSingle();

      if (resArena.error && (resArena.error.code === '42P01' || resArena.error.code === 'PGRST205')) {
        resArena = await supabaseServer
          .from('arenas')
          .select('id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores')
          .eq('id', arenaId)
          .maybeSingle();
      }

      arena = !resArena.error ? resArena.data : null;
      if (!arena) return vazio;

      const resQuadras = await supabaseServer
        .from('quadras')
        .select('id, nome, status, foto_url')
        .eq('arena_id', arenaId)
        .order('nome', { ascending: true });

      quadras = !resQuadras.error && Array.isArray(resQuadras.data) ? resQuadras.data : [];
      await cacheSetJson(cacheKey, { arena, quadras }, 60);
    }

    const idsQuadras = quadras.map((q) => q.id).filter(Boolean);

    if (idsQuadras.length === 0) {
      return { arena, quadras, replays: [], totalReplays: 0, initialDateStr };
    }

    const inicioIso = new Date(`${initialDateStr}T00:00:00-03:00`).toISOString();
    const fimIso = new Date(`${initialDateStr}T23:59:59.999-03:00`).toISOString();

    let resReplays = await supabaseServer
      .from('public_replays')
      .select('id, quadra_id, quadra_nome, thumbnail_url, criado_em', { count: 'exact' })
      .in('quadra_id', idsQuadras)
      .gte('criado_em', inicioIso)
      .lte('criado_em', fimIso)
      .order('criado_em', { ascending: false })
      .range(0, TAMANHO_PAGINA_INICIAL - 1);

    if (resReplays.error && (resReplays.error.code === '42P01' || resReplays.error.code === 'PGRST205')) {
      resReplays = await supabaseServer
        .from('replays')
        .select('id, quadra_id, thumbnail_url, criado_em, quadras(id, nome)', { count: 'exact' })
        .in('quadra_id', idsQuadras)
        .gte('criado_em', inicioIso)
        .lte('criado_em', fimIso)
        .order('criado_em', { ascending: false })
        .range(0, TAMANHO_PAGINA_INICIAL - 1);
    }

    const replays = !resReplays.error && Array.isArray(resReplays.data) ? resReplays.data : [];
    const totalReplays =
      typeof resReplays.count === 'number' ? resReplays.count : replays.length;

    return {
      arena,
      quadras,
      replays,
      totalReplays,
      initialDateStr,
    };
  } catch {
    return vazio;
  }
});

export async function generateMetadata({ params }) {
  const { arenaId } = await params;
  const { arena } = await buscarDadosIniciaisArena(arenaId);

  if (!arena) {
    return {
      title: 'Replays da Arena',
      description: 'Assista e baixe seus lances esportivos no FOX REPLAY.',
      alternates: { canonical: `/arena/${arenaId}` },
    };
  }

  const localizacao = [arena.cidade, arena.estado].filter(Boolean).join(' - ');
  const titulo = localizacao
    ? `${arena.nome} (${localizacao}) — Replays e Jogadas`
    : `${arena.nome} — Replays e Jogadas`;
  const descricao = localizacao
    ? `Assista, baixe e compartilhe os melhores lances e replays da ${arena.nome} em ${localizacao} pelo FOX REPLAY.`
    : `Assista, baixe e compartilhe os melhores lances e replays da ${arena.nome} pelo FOX REPLAY.`;

  const imagem = arena.logo_url || '/logo-fox.jpeg';

  return {
    title: titulo,
    description: descricao,
    alternates: {
      canonical: `/arena/${arenaId}`,
    },
    openGraph: {
      title: `${titulo} | FOX REPLAY`,
      description: descricao,
      url: `https://www.foxreplay.com.br/arena/${arenaId}`,
      type: 'website',
      images: [{ url: imagem, alt: arena.nome }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${titulo} | FOX REPLAY`,
      description: descricao,
      images: [imagem],
    },
  };
}

export default async function PaginaArena({ params }) {
  const { arenaId } = await params;
  const dadosIniciais = await buscarDadosIniciaisArena(arenaId);

  return (
    <ArenaClient
      initialArena={dadosIniciais.arena}
      initialQuadras={dadosIniciais.quadras}
      initialReplays={dadosIniciais.replays}
      initialTotalReplays={dadosIniciais.totalReplays}
      initialDateStr={dadosIniciais.initialDateStr}
    />
  );
}
