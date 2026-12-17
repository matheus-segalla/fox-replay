import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import {
  exigirSuperAdminApi,
  jsonAdminNoStore,
  registrarAuditoriaAdmin,
  validarOrigemMutacaoAdmin,
} from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';
import { getTotemRelease } from '@/lib/totemRelease';

export const runtime = 'nodejs';

const ALLOWED_ACTIONS = new Set([
  'status',
  'logs',
  'test_camera',
  'diag_network',
  'clear_offline_queue',
  'restart_camera',
  'reconnect_wifi',
  'update_totem',
  'restart_service',
  'reboot',
]);

const HOST_SCOPED_ACTIONS = new Set([
  'update_totem',
  'reboot',
  'restart_service',
  'reconnect_wifi',
]);

const ALLOWED_SCOPES = new Set(['all', 'outdated', 'arena']);
const ONLINE_THRESHOLD_MS = 3 * 60 * 1000;
const DEDUP_WINDOW_MS = 15 * 60 * 1000;

/**
 * GET /api/admin/dispositivos/commands?dispositivoId=...
 * ou  GET /api/admin/dispositivos/commands?scope=fleet
 * Lista os últimos comandos remotos de um totem ou da frota inteira para o NOC.
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_cmd_get',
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

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get('scope') || '';
  const dispositivoId = searchParams.get('dispositivoId') || '';

  try {
    const supabaseAdmin = getSupabaseAdmin();

    if (scope === 'fleet') {
      const { data, error } = await supabaseAdmin
        .from('totem_commands')
        .select(
          'id, dispositivo_id, action, status, output, created_at, executed_at, dispositivos(id, token_sufixo, quadras(nome, arenas(nome)))'
        )
        .order('created_at', { ascending: false })
        .limit(30);

      if (error && error.code === '42P01') {
        return jsonAdminNoStore({ commands: [], tabelaAusente: true });
      }
      if (error) throw error;

      const commands = (data || []).map((row) => ({
        id: row.id,
        dispositivo_id: row.dispositivo_id,
        action: row.action,
        status: row.status,
        output: row.output,
        created_at: row.created_at,
        executed_at: row.executed_at,
        token_sufixo: row.dispositivos?.token_sufixo || null,
        quadra_nome: row.dispositivos?.quadras?.nome || 'Quadra',
        arena_nome: row.dispositivos?.quadras?.arenas?.nome || 'Arena',
      }));

      return jsonAdminNoStore({ commands, tabelaAusente: false });
    }

    if (!isValidUuid(dispositivoId)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('totem_commands')
      .select('id, action, status, output, created_at, executed_at')
      .eq('dispositivo_id', dispositivoId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error && error.code === '42P01') {
      return jsonAdminNoStore({ commands: [], tabelaAusente: true });
    }
    if (error) throw error;

    return jsonAdminNoStore({ commands: data || [], tabelaAusente: false });
  } catch (err) {
    console.error('Erro em GET /api/admin/dispositivos/commands:', err);
    return jsonAdminNoStore({ error: 'Falha ao consultar comandos remotos.' }, { status: 500 });
  }
}

/**
 * POST /api/admin/dispositivos/commands
 * Enfileira um comando remoto da allowlist para:
 * - Um único totem: { dispositivo_id, action }
 * - Em lote (frota/arena/desatualizados): { scope: 'all'|'outdated'|'arena', action, arena_id?, only_online? }
 */
export async function POST(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_cmd_post',
    identificador: user.id,
    limite: 15,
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
    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    const scope = typeof body?.scope === 'string' ? body.scope.trim() : '';

    if (!ALLOWED_ACTIONS.has(action)) {
      return jsonAdminNoStore({ error: 'Ação não permitida.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();

    // --- MODO EM LOTE (FROTA / DESATUALIZADOS / ARENA) ---
    if (scope) {
      if (!ALLOWED_SCOPES.has(scope)) {
        return jsonAdminNoStore({ error: 'Escopo de lote inválido.' }, { status: 400 });
      }

      const arenaId = typeof body?.arena_id === 'string' ? body.arena_id.trim() : '';
      if (scope === 'arena' && !isValidUuid(arenaId)) {
        return jsonAdminNoStore({ error: 'ID da arena inválido para ação em lote.' }, { status: 400 });
      }

      const onlyOnline = body?.only_online === true;
      const agoraMs = Date.now();
      const limiteOnlineIso = new Date(agoraMs - ONLINE_THRESHOLD_MS).toISOString();

      const buildQuery = (cols) => {
        let q = supabaseAdmin.from('dispositivos').select(cols);
        if (scope === 'arena') {
          q = q.eq('quadras.arena_id', arenaId);
        }
        if (onlyOnline) {
          q = q.gt('ultimo_heartbeat', limiteOnlineIso);
        }
        return q;
      };

      const quadraJoin = scope === 'arena' ? 'quadras!inner(arena_id)' : 'quadras(arena_id)';
      let resDisps = await buildQuery(
        `id, ultimo_heartbeat, daemon_version, daemon_sha256, host_id, canal_indice, ${quadraJoin}`
      );

      if (resDisps.error && resDisps.error.code === '42703') {
        resDisps = await buildQuery(
          `id, ultimo_heartbeat, daemon_version, daemon_sha256, ${quadraJoin}`
        );
      }
      if (resDisps.error && resDisps.error.code === '42703') {
        resDisps = await buildQuery(`id, ultimo_heartbeat, ${quadraJoin}`);
      }
      if (resDisps.error) throw resDisps.error;

      let releaseAtual = null;
      if (scope === 'outdated') {
        releaseAtual = getTotemRelease({ incluirConteudo: false });
      }

      let alvos = (resDisps.data || []).filter((d) => {
        if (scope === 'arena' && d.quadras?.arena_id !== arenaId) return false;
        if (onlyOnline) {
          const lastMs = d.ultimo_heartbeat ? Date.parse(d.ultimo_heartbeat) : 0;
          if (!lastMs || agoraMs - lastMs >= ONLINE_THRESHOLD_MS) return false;
        }
        if (scope === 'outdated' && releaseAtual) {
          const mesmoSha = Boolean(d.daemon_sha256 && d.daemon_sha256 === releaseAtual.sha256);
          const mesmaVersao = Boolean(d.daemon_version && d.daemon_version === releaseAtual.version);
          if (mesmoSha && mesmaVersao) return false;
        }
        return true;
      });

      // Deduplicação por host_id em comandos de host (ex.: 4 câmeras no mesmo Raspberry Pi)
      const idsPorHost = new Map();
      if (HOST_SCOPED_ACTIONS.has(action)) {
        const semHost = [];
        const representantesPorHost = new Map();

        for (const d of alvos) {
          const hostKey = typeof d.host_id === 'string' ? d.host_id.trim() : '';
          if (!hostKey) {
            semHost.push(d);
            continue;
          }

          if (!idsPorHost.has(hostKey)) {
            idsPorHost.set(hostKey, []);
          }
          idsPorHost.get(hostKey).push(d.id);

          const atual = representantesPorHost.get(hostKey);
          if (!atual) {
            representantesPorHost.set(hostKey, d);
          } else {
            const idxNovo = typeof d.canal_indice === 'number' ? d.canal_indice : null;
            const idxAtual = typeof atual.canal_indice === 'number' ? atual.canal_indice : null;
            if (idxNovo !== null && (idxAtual === null || idxNovo < idxAtual)) {
              representantesPorHost.set(hostKey, d);
            }
          }
        }

        alvos = [...semHost, ...representantesPorHost.values()];
      }

      const totalTargets = alvos.length;
      if (totalTargets === 0) {
        return jsonAdminNoStore({
          bulk: true,
          action,
          scope,
          total_targets: 0,
          enqueued: 0,
          skipped: 0,
          commands: [],
        });
      }

      // Evitar duplicação: pula dispositivos (ou hosts em ações de host) que já possuem este comando pending/running nos últimos 15 min
      const limiteDedup = new Date(agoraMs - DEDUP_WINDOW_MS).toISOString();
      const idsAlvoParaDedup = HOST_SCOPED_ACTIONS.has(action)
        ? Array.from(
            new Set(
              alvos.flatMap((d) => {
                const hostKey = typeof d.host_id === 'string' ? d.host_id.trim() : '';
                return hostKey && idsPorHost.has(hostKey) ? idsPorHost.get(hostKey) : [d.id];
              })
            )
          )
        : alvos.map((d) => d.id);

      const { data: existentes, error: errExist } = await supabaseAdmin
        .from('totem_commands')
        .select('dispositivo_id')
        .in('dispositivo_id', idsAlvoParaDedup)
        .eq('action', action)
        .in('status', ['pending', 'running'])
        .gte('created_at', limiteDedup);

      if (errExist && errExist.code === '42P01') {
        return jsonAdminNoStore(
          { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
          { status: 400 }
        );
      }
      if (errExist) throw errExist;

      const jaNaFila = new Set((existentes || []).map((r) => r.dispositivo_id));
      const paraInserir = alvos
        .filter((d) => {
          if (jaNaFila.has(d.id)) return false;
          if (HOST_SCOPED_ACTIONS.has(action)) {
            const hostKey = typeof d.host_id === 'string' ? d.host_id.trim() : '';
            if (hostKey && idsPorHost.has(hostKey)) {
              return !idsPorHost.get(hostKey).some((idIrmao) => jaNaFila.has(idIrmao));
            }
          }
          return true;
        })
        .map((d) => ({
          dispositivo_id: d.id,
          action,
          status: 'pending',
          created_by: user?.id || null,
        }));

      const skipped = totalTargets - paraInserir.length;
      if (paraInserir.length === 0) {
        return jsonAdminNoStore({
          bulk: true,
          action,
          scope,
          total_targets: totalTargets,
          enqueued: 0,
          skipped,
          commands: [],
        });
      }

      const { data: inseridos, error: errIns } = await supabaseAdmin
        .from('totem_commands')
        .insert(paraInserir)
        .select('id, dispositivo_id, action, status, output, created_at, executed_at');

      if (errIns && errIns.code === '42P01') {
        return jsonAdminNoStore(
          { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
          { status: 400 }
        );
      }
      if (errIns) throw errIns;

      await registrarAuditoriaAdmin(supabaseAdmin, {
        actor: user,
        action: `fleet.${action}`,
        targetType: scope === 'arena' ? 'arena' : 'fleet',
        targetId: scope === 'arena' ? arenaId : scope,
        metadata: {
          scope,
          only_online: onlyOnline,
          total_targets: totalTargets,
          enqueued: inseridos?.length || 0,
          skipped,
        },
      });

      return jsonAdminNoStore(
        {
          bulk: true,
          action,
          scope,
          total_targets: totalTargets,
          enqueued: inseridos?.length || 0,
          skipped,
          commands: inseridos || [],
        },
        { status: 201 }
      );
    }

    // --- MODO INDIVIDUAL (COMPATÍVEL COM TERMINAL POR TOTEM) ---
    const dispositivoId = body?.dispositivo_id || '';
    if (!isValidUuid(dispositivoId)) {
      return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('totem_commands')
      .insert([
        {
          dispositivo_id: dispositivoId,
          action,
          status: 'pending',
          created_by: user?.id || null,
        },
      ])
      .select('id, action, status, output, created_at, executed_at')
      .single();

    if (error && error.code === '42P01') {
      return jsonAdminNoStore(
        { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
        { status: 400 }
      );
    }
    if (error) throw error;

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: `totem.${action}`,
      targetType: 'dispositivo',
      targetId: dispositivoId,
      metadata: { command_id: data?.id || null },
    });

    return jsonAdminNoStore({ command: data }, { status: 201 });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/commands:', err);
    return jsonAdminNoStore({ error: 'Falha ao enfileirar comando remoto.' }, { status: 500 });
  }
}
