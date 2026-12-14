import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { exigirSuperAdminApi } from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { getServerAppUrl } from '@/lib/appUrl';
import { isValidUuid, mascararUrlRtsp } from '@/lib/validators';
import { invalidarCacheArena } from '@/lib/redisCache';
import { getTotemRelease } from '@/lib/totemRelease';

const ARENA_ADMIN_COLUMNS =
  'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, ativa, criado_em';
const ARENA_ADMIN_COLUMNS_LEGACY =
  'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, criado_em';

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
    criado_em: disp.criado_em,
  };
}

async function buscarMapaGestoresPorIds(supabaseAdmin, userIds) {
  const unicos = Array.from(new Set(userIds.filter(Boolean)));
  const mapa = new Map();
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

async function localizarUsuarioPorEmail(supabaseAdmin, emailAlvo) {
  const alvo = emailAlvo.toLowerCase().trim();
  if (!alvo) return null;

  // Consulta direta via RPC restrita a service_role (sem teto de 4.000 contas)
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

  // Fallback transitório apenas caso a migração 012 ainda não tenha sido aplicada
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
 * Retorna todas as arenas com quadras, dispositivos e dados do gestor criador (e-mail e telefone).
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_get',
    identificador: user.id,
    limite: 60,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();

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

    if (resArenas.error && resArenas.error.code === '42703') {
      resArenas = await supabaseAdmin
        .from('arenas')
        .select(
          'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, limite_quadras, plano_nome, ativa, criado_em, quadras(id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_sufixo, token_rotacionado_em, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, criado_em))'
        )
        .order('nome', { ascending: true });
    }

    if (resArenas.error && resArenas.error.code === '42703') {
      resArenas = await supabaseAdmin
        .from('arenas')
        .select(
          'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, limite_quadras, plano_nome, ativa, criado_em, quadras(id, arena_id, nome, status, foto_url, criado_em, dispositivos(id, quadra_id, token_autenticacao, camera_url, ultimo_heartbeat, camera_online, fila_offline_qtd, ultimo_erro, ultimo_erro_em, criado_em))'
        )
        .order('nome', { ascending: true });
    }

    const resCount = await supabaseAdmin
      .from('replays')
      .select('id', { count: 'exact', head: true });

    if (resArenas.error) throw resArenas.error;

    const listaArenas = resArenas.data || [];
    const mapaUsuarios = await buscarMapaGestoresPorIds(
      supabaseAdmin,
      listaArenas.map((a) => a.usuario_id)
    );

    const arenasEnriquecidas = listaArenas.map((arena) => {
      const usuario = arena.usuario_id ? mapaUsuarios.get(arena.usuario_id) : null;
      const meta = usuario?.user_metadata || {};
      const telefone = meta.telefone || meta.phone || usuario?.phone || '';
      const nomeGestor = meta.nome_completo || meta.name || '';

      return {
        ...arena,
        quadras: (arena.quadras || []).map((q) => ({
          ...q,
          dispositivos: (q.dispositivos || []).map(sanitizarDispositivoNoc),
        })),
        gestor_email: usuario?.email || null,
        gestor_nome: nomeGestor || null,
        gestor_telefone: telefone || null,
      };
    });

    let latestTotemRelease = null;
    try {
      const rel = getTotemRelease({ incluirConteudo: false });
      latestTotemRelease = { version: rel.version, sha256: rel.sha256 };
    } catch (relErr) {
      console.warn('Não foi possível ler metadados de release do totem:', relErr?.message);
    }

    return NextResponse.json({
      arenas: arenasEnriquecidas,
      totalReplays: resCount.count || 0,
      latestTotemRelease,
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/arenas:', err);
    return NextResponse.json(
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
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_post',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const nome = (body?.nome || '').trim();
    const cidade = (body?.cidade || '').trim();
    const estado = (body?.estado || 'SP').trim().toUpperCase().slice(0, 2);
    const emailGestor = (body?.email_gestor || '').trim().toLowerCase();
    const nomeGestor = (body?.nome_gestor || '').trim();
    const telefoneGestor = (body?.telefone_gestor || '').trim();
    const limiteQuadras = Math.max(1, Math.min(100, parseInt(body?.limite_quadras, 10) || 2));
    const planoNome = (body?.plano_nome || `Plano ${limiteQuadras} ${limiteQuadras === 1 ? 'Quadra' : 'Quadras'}`).trim();

    if (!nome || !emailGestor || !emailGestor.includes('@')) {
      return NextResponse.json(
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
        return NextResponse.json(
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
      // Atualiza telefone/nome nos metadados do gestor se informados no cadastro da arena
      const metaAtual = usuarioGestor.user_metadata || {};
      await supabaseAdmin.auth.admin.updateUserById(usuarioGestor.id, {
        user_metadata: {
          ...metaAtual,
          ...(nomeGestor ? { nome_completo: nomeGestor } : {}),
          ...(telefoneGestor ? { telefone: telefoneGestor } : {}),
        },
      }).catch(() => {});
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

    // Fallback caso a coluna `ativa` ainda não exista antes da migração V3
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

    await invalidarCacheArena(arenaCriada.id);
    revalidatePath('/');
    revalidatePath(`/arena/${arenaCriada.id}`);

    return NextResponse.json(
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
    return NextResponse.json(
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
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_arenas_patch',
    identificador: user.id,
    limite: 20,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const id = (body?.id || '').trim();
    if (!isValidUuid(id)) {
      return NextResponse.json({ error: 'ID da arena inválido.' }, { status: 400 });
    }

    const atualizacao = {};
    if (typeof body.nome === 'string' && body.nome.trim()) {
      atualizacao.nome = body.nome.trim();
    }
    if (typeof body.cidade === 'string') {
      atualizacao.cidade = body.cidade.trim() || null;
    }
    if (typeof body.estado === 'string') {
      atualizacao.estado = body.estado.trim().toUpperCase().slice(0, 2) || null;
    }
    if (typeof body.plano_nome === 'string' && body.plano_nome.trim()) {
      atualizacao.plano_nome = body.plano_nome.trim();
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
      return NextResponse.json({ error: 'Nenhum campo válido para atualizar.' }, { status: 400 });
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
        return NextResponse.json(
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
        return NextResponse.json({ error: 'Arena não encontrada.' }, { status: 404 });
      }
      arenaAtualizada = data;
    }

    // Atualiza telefone nos metadados do gestor, se enviado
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
              telefone: body.telefone_gestor.trim(),
            },
          }
        );
        if (errUpdateUser) {
          console.error('Erro ao atualizar telefone do gestor:', errUpdateUser);
        }
      }
    }

    await invalidarCacheArena(arenaAtualizada.id);
    revalidatePath('/');
    revalidatePath(`/arena/${arenaAtualizada.id}`);

    return NextResponse.json({ arena: arenaAtualizada });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/arenas:', err);
    return NextResponse.json({ error: 'Erro interno ao atualizar arena.' }, { status: 500 });
  }
}
