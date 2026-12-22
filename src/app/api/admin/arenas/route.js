import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { getServerAppUrl } from '@/lib/appUrl';
import { isValidUuid, mascararUrlRtsp } from '@/lib/validators';
import {
  cacheDel,
  cacheGetJson,
  cacheSetJson,
  invalidarCacheArena,
} from '@/lib/redisCache';
import { getTotemRelease } from '@/lib/totemRelease';
import { removerArquivosReplays } from '@/lib/mediaCleanup';

const ARENA_ADMIN_COLUMNS =
  'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, logo_video_url, patrocinadores, limite_quadras, plano_nome, ativa, criado_em';
const ARENA_ADMIN_COLUMNS_LEGACY =
  'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, criado_em';

const ALLOWED_PAGE_SIZES = new Set([12, 15, 20, 50]);
const ALLOWED_STATUS_FILTERS = new Set([
  'todas',
  'alertas',
  'online',
  'pausadas',
  'desatualizadas',
  'sem_totem',
]);
const ALLOWED_SORTS = new Set(['alertas_primeiro', 'nome_asc', 'criado_desc']);
const ONLINE_THRESHOLD_MS = 3 * 60 * 1000;

const CACHE_KEY_NOC_OVERVIEW = 'cache:noc:overview:v1';
const CACHE_KEY_NOC_REPLAYS = 'cache:noc:replays_count:v1';

function gerarSlug(texto) {
  const base = texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const sufixo = crypto.randomInt(1000, 9999);
  return `${base || 'arena'}-${sufixo}`;
}

function sanitizarDispositivoNoc(disp) {
  const sufixo =
    disp.token_sufixo ??
    (typeof disp.token_autenticacao === 'string' && disp.token_autenticacao
      ? disp.token_autenticacao.slice(-8)
      : null);

  return {
    id: disp.id,
    quadra_id: disp.quadra_id,
    token_sufixo: sufixo,
    token_rotacionado_em: disp.token_rotacionado_em || null,
    camera_url: mascararUrlRtsp(disp.camera_url),
    possui_camera_url: Boolean(disp.camera_url),
    ultimo_heartbeat: disp.ultimo_heartbeat || null,
    camera_online: disp.camera_online ?? true,
    fila_offline_qtd: disp.fila_offline_qtd || 0,
    ultimo_erro: disp.ultimo_erro || null,
    ultimo_erro_em: disp.ultimo_erro_em || null,
    daemon_version: disp.daemon_version || null,
    daemon_sha256: disp.daemon_sha256 || null,
    host_id: disp.host_id || null,
    canal_indice: disp.canal_indice ?? null,
    gpio_pin: disp.gpio_pin ?? null,
    telemetria: disp.telemetria && typeof disp.telemetria === 'object' ? disp.telemetria : null,
    criado_em: disp.criado_em,
  };
}

function avaliarSaudeTotemServer(disp, agoraMs) {
  if (!disp) return 'sem_totem';
  const lastMs = disp.ultimo_heartbeat ? Date.parse(disp.ultimo_heartbeat) : 0;
  const online = lastMs > 0 && agoraMs - lastMs < ONLINE_THRESHOLD_MS;
  if (!online) return 'offline';
  if (disp.camera_online === false) return 'camera_off';
  return 'online';
}

function analisarArenaServer(arena, latestTotemRelease, agoraMs) {
  const quadras = arena.quadras || [];
  let online = 0;
  let offline = 0;
  let cameraOff = 0;
  let semTotem = 0;
  let filaOffline = 0;
  let totensTotal = 0;
  let totensDesatualizados = 0;

  for (const q of quadras) {
    const disp = q.dispositivos?.[0] || null;
    if (!disp) {
      semTotem += 1;
      continue;
    }
    totensTotal += 1;
    if (disp.fila_offline_qtd > 0) filaOffline += disp.fila_offline_qtd;
    const st = avaliarSaudeTotemServer(disp, agoraMs);
    if (st === 'online') online += 1;
    else if (st === 'camera_off') cameraOff += 1;
    else offline += 1;

    if (latestTotemRelease?.sha256) {
      const atualizado =
        disp.daemon_sha256 === latestTotemRelease.sha256 &&
        (!latestTotemRelease.version || disp.daemon_version === latestTotemRelease.version);
      if (!atualizado) totensDesatualizados += 1;
    }
  }

  const ativa = arena.ativa !== false;
  const temAlerta = ativa && (offline > 0 || cameraOff > 0 || filaOffline > 0);
  const cemPorcentoOnline =
    ativa && quadras.length > 0 && online === quadras.length && offline === 0 && cameraOff === 0 && filaOffline === 0;

  let prioridade = 3;
  if (!ativa) prioridade = 4;
  else if (cameraOff > 0) prioridade = 0;
  else if (offline > 0) prioridade = 1;
  else if (filaOffline > 0 || totensDesatualizados > 0) prioridade = 2;

  return {
    totalQuadras: quadras.length,
    totensTotal,
    online,
    offline,
    cameraOff,
    semTotem,
    filaOffline,
    totensDesatualizados,
    temAlerta,
    cemPorcentoOnline,
    prioridade,
  };
}

async function buscarMapaGestoresPorIds(supabaseAdmin, userIds) {
  const unicos = Array.from(new Set(userIds.filter(Boolean)));
  const mapa = new Map();
  if (unicos.length === 0) return mapa;

  // Tenta RPC em lote (migração 017) — 1 única query SQL
  const { data: rpcUsers, error: rpcErr } = await supabaseAdmin.rpc(
    'admin_buscar_usuarios_por_ids',
    { p_ids: unicos }
  );

  if (!rpcErr && Array.isArray(rpcUsers)) {
    for (const u of rpcUsers) {
      if (u?.id) {
        mapa.set(u.id, {
          id: u.id,
          email: u.email,
          user_metadata: u.raw_user_meta_data || {},
        });
      }
    }
    return mapa;
  }

  // Fallback transitório caso a migração 017 ainda não tenha sido aplicada
  const LOTE = 10;
  for (let i = 0; i < unicos.length; i += LOTE) {
    const slice = unicos.slice(i, i + LOTE);
    const resultados = await Promise.all(
      slice.map((uid) => supabaseAdmin.auth.admin.getUserById(uid).catch(() => null))
    );
    for (const res of resultados) {
      const u = res?.data?.user;
      if (u) mapa.set(u.id, u);
    }
  }
  return mapa;
}

async function buscarQuadrasPorArenas(supabaseAdmin, arenaIds) {
  if (!arenaIds.length) return new Map();

  let res = await supabaseAdmin
    .from('quadras')
    .select(
      'id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, daemon_version, daemon_sha256, host_id, canal_indice, gpio_pin, telemetria, criado_em)'
    )
    .in('arena_id', arenaIds)
    .order('nome', { ascending: true });

  if (res.error && res.error.code === '42703') {
    res = await supabaseAdmin
      .from('quadras')
      .select(
        'id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, daemon_version, daemon_sha256, host_id, canal_indice, gpio_pin, criado_em)'
      )
      .in('arena_id', arenaIds)
      .order('nome', { ascending: true });
  }

  if (res.error && res.error.code === '42703') {
    res = await supabaseAdmin
      .from('quadras')
      .select(
        'id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, daemon_version, daemon_sha256, criado_em)'
      )
      .in('arena_id', arenaIds)
      .order('nome', { ascending: true });
  }

  if (res.error && res.error.code === '42703') {
    res = await supabaseAdmin
      .from('quadras')
      .select(
        'id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, criado_em)'
      )
      .in('arena_id', arenaIds)
      .order('nome', { ascending: true });
  }

  if (res.error) throw res.error;

  const porArena = new Map();
  for (const q of res.data || []) {
    if (!porArena.has(q.arena_id)) porArena.set(q.arena_id, []);
    porArena.get(q.arena_id).push({
      ...q,
      dispositivos: (q.dispositivos || []).map(sanitizarDispositivoNoc),
    });
  }
  return porArena;
}

async function obterTotalReplays(supabaseAdmin, forceRefresh = false) {
  if (!forceRefresh) {
    const cached = await cacheGetJson(CACHE_KEY_NOC_REPLAYS);
    if (cached && typeof cached.count === 'number') {
      return cached.count;
    }
  }
  const { count } = await supabaseAdmin
    .from('replays')
    .select('id', { count: 'exact', head: true });
  const total = count || 0;
  await cacheSetJson(CACHE_KEY_NOC_REPLAYS, { count: total }, 60);
  return total;
}

async function invalidarCacheNocOverview() {
  await cacheDel(CACHE_KEY_NOC_OVERVIEW, CACHE_KEY_NOC_REPLAYS);
}

async function localizarUsuarioPorEmail(supabaseAdmin, emailAlvo) {
  const alvo = emailAlvo.toLowerCase().trim();
  if (!alvo) return null;

  const { data, error } = await supabaseAdmin.rpc('admin_buscar_usuario_por_email', {
    p_email: alvo,
  });

  if (!error) {
    const encontrado = Array.isArray(data) ? data[0] : data;
    if (!encontrado?.id) return null;
    return {
      id: encontrado.id,
      email: encontrado.email,
      user_metadata: encontrado.raw_user_meta_data || {},
    };
  }

  if (error.code === '42883' || error.code === 'PGRST202') {
    let page = 1;
    const perPage = 200;
    while (page <= 20) {
      const { data: listData, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage,
      });
      if (listErr || !listData?.users?.length) break;
      const encontrado = listData.users.find((u) => (u.email || '').toLowerCase() === alvo);
      if (encontrado) return encontrado;
      if (listData.users.length < perPage) break;
      page += 1;
    }
    return null;
  }

  console.error('Erro ao buscar usuário por e-mail via RPC:', error);
  throw new Error('Falha ao consultar conta do gestor.');
}

/**
 * GET /api/admin/arenas
 * - `?mode=options` (e opcional `?arenaId=<uuid>`): catálogo leve para seletores de modais (Pareamento / Frota).
 * - Padrão: listagem paginada, filtrada e ordenada no servidor + KPIs globais cacheados.
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_get',
    identificador: user.id,
    limite: 90,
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
    const { searchParams } = new URL(request.url);
    const mode = (searchParams.get('mode') || '').trim();

    // Modo leve de opções para seletores (Pareamento Master / Frota OTA)
    if (mode === 'options') {
      const arenaIdParam = (searchParams.get('arenaId') || '').trim();
      if (arenaIdParam) {
        if (!isValidUuid(arenaIdParam)) {
          return jsonAdminNoStore({ error: 'ID da arena inválido.' }, { status: 400 });
        }
        const { data: quadrasData, error: errQ } = await supabaseAdmin
          .from('quadras')
          .select('id, nome, status')
          .eq('arena_id', arenaIdParam)
          .order('nome', { ascending: true });
        if (errQ) throw errQ;
        return jsonAdminNoStore({ quadras: quadrasData || [] });
      }

      const { data: optionsData, error: errOpt } = await supabaseAdmin
        .from('arenas')
        .select('id, nome, cidade, estado, ativa')
        .order('nome', { ascending: true })
        .limit(500);
      if (errOpt) throw errOpt;

      return jsonAdminNoStore({ options: optionsData || [] });
    }

    // Parâmetros de paginação, busca, filtro e ordenação
    const pageRaw = parseInt(searchParams.get('page') || '1', 10);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.min(pageRaw, 1000) : 1;

    const pageSizeRaw = parseInt(searchParams.get('pageSize') || '15', 10);
    const pageSize = ALLOWED_PAGE_SIZES.has(pageSizeRaw) ? pageSizeRaw : 15;

    const q = (searchParams.get('q') || '').trim().slice(0, 100);
    const statusRaw = (searchParams.get('status') || 'todas').trim();
    const status = ALLOWED_STATUS_FILTERS.has(statusRaw) ? statusRaw : 'todas';

    const sortRaw = (searchParams.get('sort') || 'alertas_primeiro').trim();
    const sort = ALLOWED_SORTS.has(sortRaw) ? sortRaw : 'alertas_primeiro';

    const forceRefresh = searchParams.get('refresh') === '1';

    let latestTotemRelease = null;
    try {
      const rel = getTotemRelease({ incluirConteudo: false });
      latestTotemRelease = { version: rel.version, sha256: rel.sha256 };
    } catch (relErr) {
      console.warn('Não foi possível ler metadados de release do totem:', relErr?.message);
    }

    // Caminho principal escalável (Migração 017: RPC paginada + resumo global)
    const { data: rpcArenas, error: rpcListErr } = await supabaseAdmin.rpc(
      'admin_noc_listar_arenas',
      {
        p_search: q || null,
        p_status: status,
        p_sort: sort,
        p_page: page,
        p_page_size: pageSize,
        p_release_version: latestTotemRelease?.version || null,
        p_release_sha256: latestTotemRelease?.sha256 || null,
      }
    );

    if (!rpcListErr && Array.isArray(rpcArenas)) {
      const totalItems = rpcArenas.length > 0 ? Number(rpcArenas[0].total_filtered) || 0 : 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      const arenaIds = rpcArenas.map((a) => a.id);

      const [quadrasPorArena, totalReplays, resumoGlobal] = await Promise.all([
        buscarQuadrasPorArenas(supabaseAdmin, arenaIds),
        obterTotalReplays(supabaseAdmin, forceRefresh),
        (async () => {
          if (!forceRefresh) {
            const cached = await cacheGetJson(CACHE_KEY_NOC_OVERVIEW);
            if (cached && typeof cached.totalArenas === 'number') {
              return cached;
            }
          }
          const { data: resumoData, error: resumoErr } = await supabaseAdmin.rpc(
            'admin_noc_resumo_global',
            {
              p_release_version: latestTotemRelease?.version || null,
              p_release_sha256: latestTotemRelease?.sha256 || null,
            }
          );
          if (!resumoErr && resumoData) {
            await cacheSetJson(CACHE_KEY_NOC_OVERVIEW, resumoData, 20);
            return resumoData;
          }
          return null;
        })(),
      ]);

      const arenasPagina = rpcArenas.map((row) => ({
        id: row.id,
        usuario_id: row.usuario_id,
        nome: row.nome,
        slug: row.slug,
        cidade: row.cidade,
        estado: row.estado,
        foto_url: row.foto_url,
        logo_url: row.logo_url,
        logo_video_url: row.logo_video_url ?? null,
        limite_quadras: row.limite_quadras,
        plano_nome: row.plano_nome,
        ativa: row.ativa,
        criado_em: row.criado_em,
        gestor_email: row.gestor_email || null,
        gestor_nome: row.gestor_nome || null,
        gestor_telefone: row.gestor_telefone || null,
        quadras: quadrasPorArena.get(row.id) || [],
      }));

      const resumo = resumoGlobal || {
        totalArenas: totalItems,
        arenasAtivas: totalItems,
        arenasPausadas: 0,
        arenasComAlerta: 0,
        arenas100Online: 0,
        arenasDesatualizadas: 0,
        arenasSemTotem: 0,
        quadrasTotal: 0,
        totensTotal: 0,
        totensOnline: 0,
        totensOffline: 0,
        totensCameraOff: 0,
        totensDesatualizados: 0,
        filaOfflineTotal: 0,
      };

      const contagensFiltro = {
        todas: resumo.totalArenas || 0,
        alertas: resumo.arenasComAlerta || 0,
        online: resumo.arenas100Online || 0,
        desatualizadas: resumo.arenasDesatualizadas || 0,
        sem_totem: resumo.arenasSemTotem || 0,
        pausadas: resumo.arenasPausadas || 0,
      };

      return jsonAdminNoStore({
        arenas: arenasPagina,
        pagination: { page, pageSize, totalItems, totalPages },
        resumoGlobal: resumo,
        contagensFiltro,
        totalReplays,
        latestTotemRelease,
      });
    }

    // Fallback transitório caso a migração 017 ainda não tenha sido aplicada no banco
    if (rpcListErr && rpcListErr.code !== '42883' && rpcListErr.code !== 'PGRST202') {
      throw rpcListErr;
    }

    let resArenas = await supabaseAdmin
      .from('arenas')
      .select(
        'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, limite_quadras, plano_nome, ativa, criado_em, quadras(id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, daemon_version, daemon_sha256, host_id, canal_indice, gpio_pin, criado_em))'
      )
      .order('nome', { ascending: true });

    if (resArenas.error && resArenas.error.code === '42703') {
      resArenas = await supabaseAdmin
        .from('arenas')
        .select(
          'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, limite_quadras, plano_nome, ativa, criado_em, quadras(id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, daemon_version, daemon_sha256, criado_em))'
        )
        .order('nome', { ascending: true });
    }

    if (resArenas.error) throw resArenas.error;

    const listaArenas = resArenas.data || [];
    const [mapaUsuarios, totalReplays] = await Promise.all([
      buscarMapaGestoresPorIds(
        supabaseAdmin,
        listaArenas.map((a) => a.usuario_id)
      ),
      obterTotalReplays(supabaseAdmin, forceRefresh),
    ]);

    const agoraMs = Date.now();
    const arenasEnriquecidas = listaArenas.map((arena) => {
      const usuario = arena.usuario_id ? mapaUsuarios.get(arena.usuario_id) : null;
      const meta = usuario?.user_metadata || {};
      const telefone = meta.telefone || meta.phone || usuario?.phone || '';
      const nomeGestor = meta.nome_completo || meta.name || '';
      const quadras = (arena.quadras || []).map((qd) => ({
        ...qd,
        dispositivos: (qd.dispositivos || []).map(sanitizarDispositivoNoc),
      }));

      return {
        ...arena,
        quadras,
        gestor_email: usuario?.email || null,
        gestor_nome: nomeGestor || null,
        gestor_telefone: telefone || null,
      };
    });

    const resumoGlobal = {
      totalArenas: arenasEnriquecidas.length,
      arenasAtivas: 0,
      arenasPausadas: 0,
      arenasComAlerta: 0,
      arenas100Online: 0,
      arenasDesatualizadas: 0,
      arenasSemTotem: 0,
      quadrasTotal: 0,
      totensTotal: 0,
      totensOnline: 0,
      totensOffline: 0,
      totensCameraOff: 0,
      totensDesatualizados: 0,
      filaOfflineTotal: 0,
    };

    const analisadas = arenasEnriquecidas.map((a) => {
      const s = analisarArenaServer(a, latestTotemRelease, agoraMs);
      if (a.ativa === false) resumoGlobal.arenasPausadas += 1;
      else resumoGlobal.arenasAtivas += 1;
      if (s.temAlerta) resumoGlobal.arenasComAlerta += 1;
      if (s.cemPorcentoOnline) resumoGlobal.arenas100Online += 1;
      if (a.ativa !== false && s.totensDesatualizados > 0) resumoGlobal.arenasDesatualizadas += 1;
      if (a.ativa !== false && (s.totalQuadras === 0 || s.semTotem > 0)) resumoGlobal.arenasSemTotem += 1;

      resumoGlobal.quadrasTotal += s.totalQuadras;
      resumoGlobal.totensTotal += s.totensTotal;
      resumoGlobal.totensOnline += s.online;
      resumoGlobal.totensOffline += s.offline;
      resumoGlobal.totensCameraOff += s.cameraOff;
      resumoGlobal.totensDesatualizados += s.totensDesatualizados;
      resumoGlobal.filaOfflineTotal += s.filaOffline;

      return { arena: a, saude: s };
    });

    const qLower = q.toLowerCase();
    const filtradas = analisadas.filter(({ arena, saude }) => {
      if (status === 'pausadas' && arena.ativa !== false) return false;
      if (status === 'alertas' && !saude.temAlerta) return false;
      if (status === 'online' && !saude.cemPorcentoOnline) return false;
      if (status === 'desatualizadas' && (arena.ativa === false || saude.totensDesatualizados === 0)) return false;
      if (status === 'sem_totem' && (arena.ativa === false || (saude.totalQuadras > 0 && saude.semTotem === 0))) return false;

      if (!qLower) return true;
      const bateHost = (arena.quadras || []).some((qd) =>
        (qd.dispositivos?.[0]?.host_id || '').toLowerCase().includes(qLower)
      );
      return (
        bateHost ||
        (arena.nome || '').toLowerCase().includes(qLower) ||
        (arena.cidade || '').toLowerCase().includes(qLower) ||
        (arena.estado || '').toLowerCase().includes(qLower) ||
        (arena.gestor_email || '').toLowerCase().includes(qLower) ||
        (arena.gestor_nome || '').toLowerCase().includes(qLower) ||
        (arena.gestor_telefone || '').toLowerCase().includes(qLower)
      );
    });

    filtradas.sort((a, b) => {
      if (sort === 'alertas_primeiro') {
        if (a.saude.prioridade !== b.saude.prioridade) {
          return a.saude.prioridade - b.saude.prioridade;
        }
        const scoreA = a.saude.cameraOff * 10 + a.saude.offline * 5 + a.saude.filaOffline;
        const scoreB = b.saude.cameraOff * 10 + b.saude.offline * 5 + b.saude.filaOffline;
        if (scoreA !== scoreB) return scoreB - scoreA;
      } else if (sort === 'criado_desc') {
        const ta = a.arena.criado_em ? Date.parse(a.arena.criado_em) : 0;
        const tb = b.arena.criado_em ? Date.parse(b.arena.criado_em) : 0;
        if (ta !== tb) return tb - ta;
      }
      return (a.arena.nome || '').localeCompare(b.arena.nome || '', 'pt-BR');
    });

    const totalItems = filtradas.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const start = (page - 1) * pageSize;
    const pagina = filtradas.slice(start, start + pageSize).map((item) => item.arena);

    return jsonAdminNoStore({
      arenas: pagina,
      pagination: { page, pageSize, totalItems, totalPages },
      resumoGlobal,
      contagensFiltro: {
        todas: resumoGlobal.totalArenas,
        alertas: resumoGlobal.arenasComAlerta,
        online: resumoGlobal.arenas100Online,
        desatualizadas: resumoGlobal.arenasDesatualizadas,
        sem_totem: resumoGlobal.arenasSemTotem,
        pausadas: resumoGlobal.arenasPausadas,
      },
      totalReplays,
      latestTotemRelease,
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/arenas:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao carregar arenas.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/arenas
 * Cria uma nova Arena Parceira e cria (ou vincula) a conta do Gestor pelo e-mail.
 */
export async function POST(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_post',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const nome = (body?.nome || '').trim().slice(0, 120);
    const cidade = (body?.cidade || '').trim().slice(0, 80);
    const estado = (body?.estado || 'SP').trim().toUpperCase().slice(0, 2);
    const emailGestor = (body?.email_gestor || '').trim().toLowerCase().slice(0, 160);
    const nomeGestor = (body?.nome_gestor || '').trim().slice(0, 120);
    const telefoneGestor = (body?.telefone_gestor || '').trim().slice(0, 32);
    const limiteQuadras = Math.max(1, Math.min(100, parseInt(body?.limite_quadras, 10) || 2));
    const planoNome = (
      body?.plano_nome || `Plano ${limiteQuadras} ${limiteQuadras === 1 ? 'Quadra' : 'Quadras'}`
    )
      .trim()
      .slice(0, 80);

    if (!nome || !emailGestor || !emailGestor.includes('@')) {
      return jsonAdminNoStore(
        { error: 'Informe o nome da arena e um e-mail válido para o gestor.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    let usuarioGestor = await localizarUsuarioPorEmail(supabaseAdmin, emailGestor);
    const contaExistente = Boolean(usuarioGestor);
    let linkAtivacao = null;

    if (!usuarioGestor) {
      const appUrl = getServerAppUrl();
      const { data: linkData, error: errAuth } = await supabaseAdmin.auth.admin.generateLink({
        type: 'invite',
        email: emailGestor,
        options: {
          data: {
            nome_completo: nomeGestor || nome,
            telefone: telefoneGestor || undefined,
            tipo_usuario: 'gestor_arena',
          },
          redirectTo: `${appUrl}/redefinir-senha`,
        },
      });

      if (errAuth || !linkData?.user) {
        return jsonAdminNoStore(
          { error: 'Não foi possível provisionar o convite da conta do gestor.' },
          { status: 400 }
        );
      }

      usuarioGestor = linkData.user;
      const hashedToken = linkData.properties?.hashed_token;
      if (hashedToken) {
        linkAtivacao = `${appUrl}/redefinir-senha?token_hash=${encodeURIComponent(hashedToken)}&type=invite`;
      }
    } else if (telefoneGestor || nomeGestor) {
      const metaAtual = usuarioGestor.user_metadata || {};
      await supabaseAdmin.auth.admin
        .updateUserById(usuarioGestor.id, {
          user_metadata: {
            ...metaAtual,
            ...(nomeGestor ? { nome_completo: nomeGestor } : {}),
            ...(telefoneGestor ? { telefone: telefoneGestor } : {}),
          },
        })
        .catch(() => {});
    }

    const payloadArena = {
      nome,
      slug: gerarSlug(nome),
      usuario_id: usuarioGestor.id,
      cidade: cidade || null,
      estado: estado || 'SP',
      limite_quadras: limiteQuadras,
      plano_nome: planoNome,
      ativa: true,
    };

    let { data: arenaCriada, error: errArena } = await supabaseAdmin
      .from('arenas')
      .insert([payloadArena])
      .select(ARENA_ADMIN_COLUMNS)
      .single();

    if (errArena && (errArena.code === '42703' || String(errArena.message || '').includes('ativa'))) {
      delete payloadArena.ativa;
      const fallback = await supabaseAdmin
        .from('arenas')
        .insert([payloadArena])
        .select(ARENA_ADMIN_COLUMNS_LEGACY)
        .single();
      arenaCriada = fallback.data;
      errArena = fallback.error;
    }

    if (errArena || !arenaCriada) {
      throw errArena || new Error('Falha ao criar registro da arena.');
    }

    await Promise.all([
      invalidarCacheArena(arenaCriada.id),
      invalidarCacheNocOverview(),
      registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: 'arena.create',
        targetType: 'arena',
        targetId: arenaCriada.id,
        metadata: {
          nome: arenaCriada.nome,
          cidade: arenaCriada.cidade,
          estado: arenaCriada.estado,
          limite_quadras: arenaCriada.limite_quadras,
          plano_nome: arenaCriada.plano_nome,
          gestor_email: emailGestor,
          conta_existente: contaExistente,
        },
      }),
    ]);

    revalidatePath('/');
    revalidatePath(`/arena/${arenaCriada.id}`);

    return jsonAdminNoStore(
      {
        arena: arenaCriada,
        gestor: {
          id: usuarioGestor.id,
          email: emailGestor,
          telefone: telefoneGestor || null,
          contaExistente,
          linkAtivacao,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro em POST /api/admin/arenas:', err);
    return jsonAdminNoStore(
      { error: 'Erro interno ao criar arena.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/arenas
 * Edita nome, cidade/UF, plano, cota de quadras, status ou telefone do gestor de uma arena.
 */
export async function PATCH(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_patch',
    identificador: user.id,
    limite: 25,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const id = (body?.id || '').trim();
    if (!isValidUuid(id)) {
      return jsonAdminNoStore({ error: 'ID da arena inválido.' }, { status: 400 });
    }

    const atualizacao = {};
    if (typeof body.nome === 'string' && body.nome.trim()) {
      atualizacao.nome = body.nome.trim().slice(0, 120);
    }
    if (typeof body.cidade === 'string') {
      atualizacao.cidade = body.cidade.trim().slice(0, 80) || null;
    }
    if (typeof body.estado === 'string') {
      atualizacao.estado = body.estado.trim().toUpperCase().slice(0, 2) || null;
    }
    if (typeof body.plano_nome === 'string' && body.plano_nome.trim()) {
      atualizacao.plano_nome = body.plano_nome.trim().slice(0, 80);
    }
    if (body.limite_quadras !== undefined) {
      const lim = parseInt(body.limite_quadras, 10);
      if (!Number.isNaN(lim) && lim >= 1 && lim <= 100) {
        atualizacao.limite_quadras = lim;
      }
    }
    if (typeof body.ativa === 'boolean') {
      atualizacao.ativa = body.ativa;
    }

    const temTelefoneGestor = typeof body.telefone_gestor === 'string';

    if (Object.keys(atualizacao).length === 0 && !temTelefoneGestor) {
      return jsonAdminNoStore({ error: 'Nenhum campo válido para atualizar.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();

    let arenaAtualizada = null;
    if (Object.keys(atualizacao).length > 0) {
      const { data, error } = await supabaseAdmin
        .from('arenas')
        .update(atualizacao)
        .eq('id', id)
        .select(ARENA_ADMIN_COLUMNS)
        .single();

      if (error) {
        console.error('Erro Supabase em PATCH /api/admin/arenas (update):', error);
        return jsonAdminNoStore(
          { error: 'Não foi possível atualizar os dados da arena.' },
          { status: 400 }
        );
      }
      arenaAtualizada = data;
    } else {
      const { data, error } = await supabaseAdmin
        .from('arenas')
        .select(ARENA_ADMIN_COLUMNS)
        .eq('id', id)
        .single();
      if (error) {
        console.error('Erro Supabase em PATCH /api/admin/arenas (select):', error);
        return jsonAdminNoStore({ error: 'Arena não encontrada.' }, { status: 404 });
      }
      arenaAtualizada = data;
    }

    if (temTelefoneGestor && arenaAtualizada?.usuario_id) {
      const { data: userRes, error: errGetUser } = await supabaseAdmin.auth.admin.getUserById(
        arenaAtualizada.usuario_id
      );
      if (errGetUser) {
        console.error('Erro ao consultar gestor em PATCH /api/admin/arenas:', errGetUser);
      } else if (userRes?.user) {
        const metaAtual = userRes.user.user_metadata || {};
        const { error: errUpdateUser } = await supabaseAdmin.auth.admin.updateUserById(
          arenaAtualizada.usuario_id,
          {
            user_metadata: {
              ...metaAtual,
              telefone: body.telefone_gestor.trim().slice(0, 32),
            },
          }
        );
        if (errUpdateUser) {
          console.error('Erro ao atualizar telefone do gestor:', errUpdateUser);
        }
      }
    }

    const acaoAuditoria =
      Object.keys(atualizacao).length === 1 && typeof atualizacao.ativa === 'boolean' && !temTelefoneGestor
        ? atualizacao.ativa
          ? 'arena.reactivate'
          : 'arena.pause'
        : 'arena.update';

    await Promise.all([
      invalidarCacheArena(arenaAtualizada.id),
      invalidarCacheNocOverview(),
      registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: acaoAuditoria,
        targetType: 'arena',
        targetId: arenaAtualizada.id,
        metadata: {
          nome: arenaAtualizada.nome,
          campos: Object.keys(atualizacao),
          telefone_atualizado: temTelefoneGestor,
        },
      }),
    ]);

    revalidatePath('/');
    revalidatePath(`/arena/${arenaAtualizada.id}`);

    return jsonAdminNoStore({ arena: arenaAtualizada });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/arenas:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao atualizar arena.' }, { status: 500 });
  }
}

function extrairCaminhoBucketMidiaArena(publicUrl, arenaId) {
  if (!publicUrl || typeof publicUrl !== 'string' || !arenaId) return null;
  const marcador = '/storage/v1/object/public/midia-arenas/';
  const idx = publicUrl.indexOf(marcador);
  if (idx === -1) return null;

  const bruto = publicUrl.slice(idx + marcador.length).split('?')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(bruto).replace(/^\/+/, '');
  } catch {
    return null;
  }

  if (!decoded || decoded.includes('..')) return null;
  if (!decoded.startsWith(`${arenaId}/`)) return null;
  return decoded;
}

async function removerMidiaArenaStorage(supabaseAdmin, arenaId, urls = []) {
  if (!arenaId) return 0;

  const caminhos = new Set();
  for (const url of urls) {
    const caminho = extrairCaminhoBucketMidiaArena(url, arenaId);
    if (caminho) caminhos.add(caminho);
  }

  try {
    let offset = 0;
    const pageLimit = 1000;
    while (true) {
      const { data: itens, error: errList } = await supabaseAdmin.storage
        .from('midia-arenas')
        .list(arenaId, { limit: pageLimit, offset });

      if (errList || !Array.isArray(itens) || itens.length === 0) break;

      for (const item of itens) {
        if (item?.name && item.id !== null) {
          caminhos.add(`${arenaId}/${item.name}`);
        }
      }

      if (itens.length < pageLimit) break;
      offset += pageLimit;
    }
  } catch (err) {
    console.error('Erro ao listar midia-arenas para expurgo:', err);
  }

  const lista = Array.from(caminhos).filter(
    (p) => typeof p === 'string' && p.startsWith(`${arenaId}/`) && !p.includes('..')
  );

  let removidos = 0;
  for (let i = 0; i < lista.length; i += 100) {
    const lote = lista.slice(i, i + 100);
    try {
      const { error } = await supabaseAdmin.storage.from('midia-arenas').remove(lote);
      if (error) {
        console.error('Erro ao remover lote de midia-arenas:', error);
      } else {
        removidos += lote.length;
      }
    } catch (err) {
      console.error('Exceção ao remover lote de midia-arenas:', err);
    }
  }

  return removidos;
}

async function coletarArquivosArenaParaExpurgo(supabaseAdmin, arena) {
  const urls = [];
  const keys = [];
  const midiaUrls = [];

  if (arena.foto_url) midiaUrls.push(arena.foto_url);
  if (arena.logo_url) midiaUrls.push(arena.logo_url);
  if (arena.logo_video_url) midiaUrls.push(arena.logo_video_url);
  if (Array.isArray(arena.patrocinadores)) {
    for (const pat of arena.patrocinadores) {
      if (pat?.logo_url) midiaUrls.push(pat.logo_url);
    }
  }

  const { data: quadrasData, error: errQuadras } = await supabaseAdmin
    .from('quadras')
    .select('id, foto_url, dispositivos(id)')
    .eq('arena_id', arena.id);

  if (errQuadras) throw errQuadras;

  const quadras = quadrasData || [];
  const quadraIds = quadras.map((q) => q.id).filter(Boolean);
  let dispositivosCount = 0;
  for (const q of quadras) {
    if (q.foto_url) midiaUrls.push(q.foto_url);
    dispositivosCount += Array.isArray(q.dispositivos) ? q.dispositivos.length : 0;
  }

  try {
    const { data: brandings, error: errBrand } = await supabaseAdmin
      .from('arena_branding_versions')
      .select('overlay_key')
      .eq('arena_id', arena.id);

    if (errBrand && errBrand.code !== '42P01') {
      console.error('Erro ao consultar arena_branding_versions para expurgo:', errBrand);
    } else if (Array.isArray(brandings)) {
      for (const b of brandings) {
        if (b?.overlay_key) keys.push(b.overlay_key);
      }
    }
  } catch (err) {
    console.error('Exceção ao consultar arena_branding_versions para expurgo:', err);
  }

  const replayIds = [];
  for (let i = 0; i < quadraIds.length; i += 100) {
    const chunkQuadras = quadraIds.slice(i, i + 100);
    let from = 0;
    const pageSize = 1000;

    while (true) {
      let res = await supabaseAdmin
        .from('replays')
        .select('id, video_url, raw_video_url, raw_key, thumbnail_url')
        .in('quadra_id', chunkQuadras)
        .range(from, from + pageSize - 1);

      if (res.error && res.error.code === '42703') {
        res = await supabaseAdmin
          .from('replays')
          .select('id, video_url')
          .in('quadra_id', chunkQuadras)
          .range(from, from + pageSize - 1);
      }

      if (res.error) throw res.error;

      const rows = res.data || [];
      for (const r of rows) {
        if (r.id) replayIds.push(r.id);
        if (r.video_url) urls.push(r.video_url);
        if (r.raw_video_url) urls.push(r.raw_video_url);
        if (r.thumbnail_url) urls.push(r.thumbnail_url);
        if (r.raw_key) keys.push(r.raw_key);
      }

      if (rows.length < pageSize) break;
      from += pageSize;
    }
  }

  for (let i = 0; i < replayIds.length; i += 200) {
    const chunkReplays = replayIds.slice(i, i + 200);
    try {
      const { data: exportsData, error: errExp } = await supabaseAdmin
        .from('replay_exports')
        .select('output_key')
        .in('replay_id', chunkReplays);

      if (errExp && errExp.code !== '42P01') {
        console.error('Erro ao consultar replay_exports para expurgo:', errExp);
      } else if (Array.isArray(exportsData)) {
        for (const exp of exportsData) {
          if (exp?.output_key) keys.push(exp.output_key);
        }
      }
    } catch (err) {
      console.error('Exceção ao consultar replay_exports para expurgo:', err);
    }
  }

  return {
    quadrasCount: quadras.length,
    dispositivosCount,
    replaysCount: replayIds.length,
    urls,
    keys,
    midiaUrls,
  };
}

/**
 * DELETE /api/admin/arenas
 * Exclui permanentemente uma Arena, seus dados em cascata e arquivos no Storage/R2.
 * Exige confirmação textual explícita `"excluir"`. Preserva a conta do gestor em `auth.users`.
 */
export async function DELETE(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_delete',
    identificador: user.id,
    limite: 10,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return jsonAdminNoStore(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const id = (body?.id || '').trim();
    if (!isValidUuid(id)) {
      return jsonAdminNoStore({ error: 'ID da arena inválido.' }, { status: 400 });
    }

    const confirmacao = String(body?.confirmacao || '').trim().toLowerCase();
    if (confirmacao !== 'excluir') {
      return jsonAdminNoStore(
        { error: 'Digite "excluir" para confirmar a exclusão permanente da arena.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    let resArena = await supabaseAdmin
      .from('arenas')
      .select(ARENA_ADMIN_COLUMNS)
      .eq('id', id)
      .maybeSingle();

    if (resArena.error && resArena.error.code === '42703') {
      resArena = await supabaseAdmin
        .from('arenas')
        .select(ARENA_ADMIN_COLUMNS_LEGACY)
        .eq('id', id)
        .maybeSingle();
    }

    if (resArena.error) throw resArena.error;

    const arena = resArena.data;
    if (!arena) {
      return jsonAdminNoStore(
        { error: 'Arena não encontrada ou já excluída.' },
        { status: 404 }
      );
    }

    const expurgo = await coletarArquivosArenaParaExpurgo(supabaseAdmin, arena);

    const { error: errDelete } = await supabaseAdmin
      .from('arenas')
      .delete()
      .eq('id', id);

    if (errDelete) {
      console.error('Erro Supabase ao excluir arena:', errDelete);
      return jsonAdminNoStore(
        { error: 'Falha ao excluir arena do banco de dados.' },
        { status: 500 }
      );
    }

    const [arquivosReplaysRemovidos, arquivosMidiaRemovidos] = await Promise.all([
      removerArquivosReplays({
        supabaseAdmin,
        urls: expurgo.urls,
        keys: expurgo.keys,
      }).catch((err) => {
        console.error('Erro ao limpar arquivos de replays da arena:', err);
        return 0;
      }),
      removerMidiaArenaStorage(supabaseAdmin, id, expurgo.midiaUrls),
    ]);

    await Promise.all([
      invalidarCacheArena(id),
      invalidarCacheNocOverview(),
      registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: 'arena.delete',
        targetType: 'arena',
        targetId: id,
        metadata: {
          nome: arena.nome,
          cidade: arena.cidade,
          estado: arena.estado,
          quadras_removidas: expurgo.quadrasCount,
          dispositivos_removidos: expurgo.dispositivosCount,
          replays_removidos: expurgo.replaysCount,
          arquivos_replays_removidos: arquivosReplaysRemovidos,
          arquivos_midia_removidos: arquivosMidiaRemovidos,
        },
      }),
    ]);

    revalidatePath('/');
    revalidatePath(`/arena/${id}`);

    return jsonAdminNoStore({
      ok: true,
      id,
      nome: arena.nome,
      removidos: {
        quadras: expurgo.quadrasCount,
        dispositivos: expurgo.dispositivosCount,
        replays: expurgo.replaysCount,
        arquivosReplays: arquivosReplaysRemovidos,
        arquivosMidia: arquivosMidiaRemovidos,
      },
    });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/arenas:', err);
    return jsonAdminNoStore({ error: 'Erro interno ao excluir arena.' }, { status: 500 });
  }
}
