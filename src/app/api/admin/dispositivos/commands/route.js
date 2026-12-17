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
  'self_heal',
  'capture_snapshot',
  'scan_cameras',
  'ping_host',
  'trigger_test_replay',
  'test_camera',
  'diag_network',
  'list_offline_queue',
  'flush_offline_queue',
  'retry_quarantine',
  'clear_offline_queue',
  'restart_camera',
  'recover_network',
  'reconnect_wifi',
  'sync_clock',
  'restart_kiosk',
  'update_totem',
  'rollback_ota',
  'reset_channel_pairing',
  'restart_service',
  'reboot',
]);

const HOST_SCOPED_ACTIONS = new Set([
  'update_totem',
  'rollback_ota',
  'reboot',
  'restart_service',
  'recover_network',
  'reconnect_wifi',
  'sync_clock',
  'restart_kiosk',
]);

const ALLOWED_LOG_SOURCES = new Set(['daemon', 'network', 'power', 'kiosk']);
const ALLOWED_SCOPES = new Set(['all', 'outdated', 'arena']);
const ONLINE_THRESHOLD_MS = 3 * 60 * 1000;
const DEDUP_WINDOW_MS = 15 * 60 * 1000;
const FAST_POLL_WINDOW_MS = 120 * 1000;

function validarIpPrivado(host) {
  const s = String(host || '').trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return false;
  const oct = m.slice(1).map((n) => Number.parseInt(n, 10));
  if (oct.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  if (oct[0] === 10) return true;
  if (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) return true;
  if (oct[0] === 192 && oct[1] === 168) return true;
  return false;
}

function validarESanitizarPayload(action, rawPayload) {
  const p = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {};

  if (action === 'logs') {
    const source = typeof p.source === 'string' ? p.source.trim().toLowerCase() : 'daemon';
    if (!ALLOWED_LOG_SOURCES.has(source)) {
      return { error: 'Fonte de log inválida. Use daemon, network, power ou kiosk.' };
    }
    const rawLines = p.lines !== undefined ? Number.parseInt(String(p.lines), 10) : 60;
    const lines = Number.isFinite(rawLines) ? Math.max(20, Math.min(250, rawLines)) : 60;
    return { payload: { source, lines } };
  }

  if (action === 'ping_host') {
    const host = typeof p.host === 'string' ? p.host.trim() : '';
    if (!validarIpPrivado(host)) {
      return {
        error: 'Informe um IP privado da rede local válido (ex.: 192.168.1.1 ou 192.168.4.137).',
      };
    }
    return { payload: { host } };
  }

  return { payload: {} };
}

async function ativarFastPollDispositivos(supabaseAdmin, dispositivoIds) {
  if (!Array.isArray(dispositivoIds) || dispositivoIds.length === 0) return;
  try {
    const ate = new Date(Date.now() + FAST_POLL_WINDOW_MS).toISOString();
    await supabaseAdmin
      .from('dispositivos')
      .update({ fast_poll_until: ate })
      .in('id', dispositivoIds);
  } catch {
    // Best-effort: ignora se migração 021 ainda não aplicada
  }
}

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
      let resFleet = await supabaseAdmin
        .from('totem_commands')
        .select(
          'id, dispositivo_id, action, payload, status, output, result_meta, created_at, executed_at, dispositivos(id, token_sufixo, quadras(nome, arenas(nome)))'
        )
        .order('created_at', { ascending: false })
        .limit(30);

      if (resFleet.error && resFleet.error.code === '42703') {
        resFleet = await supabaseAdmin
          .from('totem_commands')
          .select(
            'id, dispositivo_id, action, status, output, created_at, executed_at, dispositivos(id, token_sufixo, quadras(nome, arenas(nome)))'
          )
          .order('created_at', { ascending: false })
          .limit(30);
      }

      if (resFleet.error && resFleet.error.code === '42P01') {
        return jsonAdminNoStore({ commands: [], tabelaAusente: true });
      }
      if (resFleet.error) throw resFleet.error;

      const commands = (resFleet.data || []).map((row) => ({
        id: row.id,
        dispositivo_id: row.dispositivo_id,
        action: row.action,
        payload: row.payload || {},
        status: row.status,
        output: row.output,
        result_meta: row.result_meta || null,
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

    let resDisp = await supabaseAdmin
      .from('totem_commands')
      .select('id, action, payload, status, output, result_meta, created_at, executed_at')
      .eq('dispositivo_id', dispositivoId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (resDisp.error && resDisp.error.code === '42703') {
      resDisp = await supabaseAdmin
        .from('totem_commands')
        .select('id, action, status, output, created_at, executed_at')
        .eq('dispositivo_id', dispositivoId)
        .order('created_at', { ascending: false })
        .limit(25);
    }

    if (resDisp.error && resDisp.error.code === '42P01') {
      return jsonAdminNoStore({ commands: [], tabelaAusente: true });
    }
    if (resDisp.error) throw resDisp.error;

    return jsonAdminNoStore({ commands: resDisp.data || [], tabelaAusente: false });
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

    const { payload: cmdPayload, error: payloadError } = validarESanitizarPayload(
      action,
      body?.payload
    );
    if (payloadError) {
      return jsonAdminNoStore({ error: payloadError }, { status: 400 });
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
          payload: cmdPayload,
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

      let resIns = await supabaseAdmin
        .from('totem_commands')
        .insert(paraInserir)
        .select('id, dispositivo_id, action, payload, status, output, result_meta, created_at, executed_at');

      if (resIns.error && resIns.error.code === '42703') {
        const semPayload = paraInserir.map(({ payload: _ignored, ...rest }) => rest);
        resIns = await supabaseAdmin
          .from('totem_commands')
          .insert(semPayload)
          .select('id, dispositivo_id, action, status, output, created_at, executed_at');
      }

      const { data: inseridos, error: errIns } = resIns;

      if (errIns && errIns.code === '42P01') {
        return jsonAdminNoStore(
          { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
          { status: 400 }
        );
      }
      if (errIns) throw errIns;

      await ativarFastPollDispositivos(
        supabaseAdmin,
        (inseridos || []).map((r) => r.dispositivo_id)
      );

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

    let resInd = await supabaseAdmin
      .from('totem_commands')
      .insert([
        {
          dispositivo_id: dispositivoId,
          action,
          payload: cmdPayload,
          status: 'pending',
          created_by: user?.id || null,
        },
      ])
      .select('id, action, payload, status, output, result_meta, created_at, executed_at')
      .single();

    if (resInd.error && resInd.error.code === '42703') {
      resInd = await supabaseAdmin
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
    }

    const { data, error } = resInd;

    if (error && error.code === '42P01') {
      return jsonAdminNoStore(
        { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
        { status: 400 }
      );
    }
    if (error) throw error;

    await ativarFastPollDispositivos(supabaseAdmin, [dispositivoId]);

    await registrarAuditoriaAdmin(supabaseAdmin, {
      actor: user,
      action: `totem.${action}`,
      targetType: 'dispositivo',
      targetId: dispositivoId,
      metadata: { command_id: data?.id || null, payload: cmdPayload },
    });

    return jsonAdminNoStore({ command: data }, { status: 201 });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/commands:', err);
    return jsonAdminNoStore({ error: 'Falha ao enfileirar comando remoto.' }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/dispositivos/commands
 * - { mode: 'fast_poll', dispositivo_id } -> ativa janela de 120s em modo tempo real (~2.5s)
 * - { mode: 'cancel', command_id } -> cancela comando ainda em status pending
 */
export async function PATCH(request) {
  const originError = validarOrigemMutacaoAdmin(request);
  if (originError) return originError;

  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_cmd_patch',
    identificador: user.id,
    limite: 40,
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
    const mode = typeof body?.mode === 'string' ? body.mode.trim() : '';
    const supabaseAdmin = getSupabaseAdmin();

    if (mode === 'fast_poll') {
      const dispositivoId = body?.dispositivo_id || '';
      if (!isValidUuid(dispositivoId)) {
        return jsonAdminNoStore({ error: 'ID do dispositivo inválido.' }, { status: 400 });
      }
      await ativarFastPollDispositivos(supabaseAdmin, [dispositivoId]);
      return jsonAdminNoStore({ ok: true, fast_poll_seconds: Math.round(FAST_POLL_WINDOW_MS / 1000) });
    }

    if (mode === 'cancel') {
      const commandId = body?.command_id || '';
      if (!isValidUuid(commandId)) {
        return jsonAdminNoStore({ error: 'ID do comando inválido.' }, { status: 400 });
      }
      const { data, error } = await supabaseAdmin
        .from('totem_commands')
        .update({
          status: 'cancelled',
          output: 'Cancelado manualmente pelo operador no NOC.',
          executed_at: new Date().toISOString(),
        })
        .eq('id', commandId)
        .eq('status', 'pending')
        .select('id, status')
        .maybeSingle();

      if (error) throw error;
      return jsonAdminNoStore({ ok: true, command: data });
    }

    return jsonAdminNoStore({ error: 'Modo inválido.' }, { status: 400 });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/dispositivos/commands:', err);
    return jsonAdminNoStore({ error: 'Falha ao atualizar comando.' }, { status: 500 });
  }
}
