import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarTotem } from '@/lib/totemAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';

const NIVEIS_VALIDOS = new Set(['error', 'warn', 'info']);
const CATEGORIAS_VALIDAS = new Set(['camera', 'upload', 'serial', 'heartbeat', 'sistema']);
const MAX_DETALHES_BYTES = 4096;
const MAX_TELEMETRIA_BYTES = 4096;
const MAX_RESULT_META_BYTES = 190_000;

const TELEMETRIA_KEYS = new Set([
  'cpu_temp_c',
  'throttled_hex',
  'undervoltage_now',
  'undervoltage_past',
  'ram_used_pct',
  'shm_used_pct',
  'disk_used_pct',
  'uptime_sec',
  'net_iface',
  'eth_carrier',
  'eth_speed_mbps',
  'ip_local',
  'gateway_ip',
  'clock_synced',
  'arduino_connected',
  'syshelper_ready',
]);

function sanitizarTelemetria(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const limpo = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!TELEMETRIA_KEYS.has(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
      limpo[k] = v;
    } else if (typeof v === 'string') {
      limpo[k] = v.trim().slice(0, 64);
    }
  }
  if (Object.keys(limpo).length === 0) return null;
  try {
    const s = JSON.stringify(limpo);
    if (Buffer.byteLength(s, 'utf8') > MAX_TELEMETRIA_BYTES) return null;
    return limpo;
  } catch {
    return null;
  }
}

function sanitizarResultMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const limpo = {};
  if (typeof raw.snapshot_b64 === 'string' && /^[A-Za-z0-9+/=\r\n]+$/.test(raw.snapshot_b64)) {
    if (raw.snapshot_b64.length <= 160_000) {
      limpo.snapshot_b64 = raw.snapshot_b64.replace(/\s+/g, '');
      limpo.mime = 'image/jpeg';
    }
  }
  if (typeof raw.replay_id === 'string' && isValidUuid(raw.replay_id)) {
    limpo.replay_id = raw.replay_id.trim();
  }
  if (typeof raw.url_jogada === 'string' && /^https?:\/\//i.test(raw.url_jogada)) {
    limpo.url_jogada = raw.url_jogada.slice(0, 300);
  }
  if (Array.isArray(raw.autofix_steps)) {
    limpo.autofix_steps = raw.autofix_steps.slice(0, 12).map((s) => ({
      step: String(s?.step || '').slice(0, 80),
      ok: Boolean(s?.ok),
      detail: String(s?.detail || '').slice(0, 240),
    }));
    limpo.all_ok = Boolean(raw.all_ok);
  }
  if (Array.isArray(raw.cameras_found)) {
    limpo.cameras_found = raw.cameras_found.slice(0, 32).map((c) => ({
      ip: String(c?.ip || '').slice(0, 45),
      port: Number(c?.port) || 554,
      latency_ms: Number(c?.latency_ms) || 0,
    }));
  }
  if (Object.keys(limpo).length === 0) return null;
  try {
    const s = JSON.stringify(limpo);
    if (Buffer.byteLength(s, 'utf8') > MAX_RESULT_META_BYTES) return null;
    return limpo;
  } catch {
    return null;
  }
}

function limitarDetalhesEvento(detalhes) {
  if (!detalhes || typeof detalhes !== 'object') return null;

  try {
    const serializado = JSON.stringify(detalhes);
    if (!serializado) return null;

    const byteLen = Buffer.byteLength(serializado, 'utf8');
    if (byteLen <= MAX_DETALHES_BYTES) {
      return JSON.parse(serializado);
    }

    return {
      _truncated: true,
      original_bytes: byteLen,
      preview: serializado.slice(0, 1024),
    };
  } catch {
    return null;
  }
}

/**
 * POST /api/totem/heartbeat
 * Chamado periodicamente (60s) pelo daemon do totem para reportar saúde em tempo real
 * (online, status da câmera RTSP, fila offline e eventos de erro) e sincronizar configurações remotas.
 */
export async function POST(request) {
  try {
    const { dispositivo, errorResponse } = await autenticarTotem(request, {
      preAuthChave: 'totem_hb_ip',
      preAuthLimite: 240,
    });
    if (errorResponse) return errorResponse;

    const rl = await verificarRateLimit(request, {
      chave: 'totem_heartbeat_post',
      identificador: dispositivo.id,
      limite: 45,
      janelaMs: 60_000,
    });
    if (!rl.permitido) {
      return NextResponse.json(
        { error: 'Muitas requisições de heartbeat. Aguarde um instante.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const cameraOnline = typeof body?.camera_online === 'boolean' ? body.camera_online : true;
    const filaOfflineQtd = Math.max(0, parseInt(body?.fila_offline_qtd, 10) || 0);
    const limparErro = body?.limpar_erro === true;

    const daemonVersionRaw =
      typeof body?.daemon_version === 'string' ? body.daemon_version.trim() : '';
    const daemonVersion = /^[0-9A-Za-z._-]{1,32}$/.test(daemonVersionRaw)
      ? daemonVersionRaw
      : null;

    const daemonShaRaw =
      typeof body?.daemon_sha256 === 'string' ? body.daemon_sha256.trim().toLowerCase() : '';
    const daemonSha256 = /^[0-9a-f]{64}$/.test(daemonShaRaw) ? daemonShaRaw : null;

    const hostIdRaw = typeof body?.host_id === 'string' ? body.host_id.trim() : '';
    const hostId = /^[a-zA-Z0-9_-]{4,64}$/.test(hostIdRaw) ? hostIdRaw : null;

    const parseInteiroFaixa = (valor, min, max) => {
      if (typeof valor === 'number') {
        return Number.isInteger(valor) && valor >= min && valor <= max ? valor : null;
      }
      if (typeof valor === 'string' && /^\d+$/.test(valor.trim())) {
        const parsed = Number.parseInt(valor.trim(), 10);
        return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
      }
      return null;
    };

    const canalIndice = parseInteiroFaixa(body?.canal_indice, 1, 8);
    const gpioPin = parseInteiroFaixa(body?.gpio_pin, 2, 27);
    const telemetria = sanitizarTelemetria(body?.telemetry);

    const eventosBrutos = Array.isArray(body?.eventos) ? body.eventos.slice(0, 20) : [];
    const eventosValidos = eventosBrutos
      .filter((ev) => ev && typeof ev.mensagem === 'string' && ev.mensagem.trim())
      .map((ev) => ({
        dispositivo_id: dispositivo.id,
        nivel: NIVEIS_VALIDOS.has(ev.nivel) ? ev.nivel : 'error',
        categoria: CATEGORIAS_VALIDAS.has(ev.categoria) ? ev.categoria : 'sistema',
        mensagem: ev.mensagem.trim().slice(0, 500),
        detalhes: limitarDetalhesEvento(ev.detalhes),
        criado_em:
          typeof ev.criado_em === 'string' && !Number.isNaN(Date.parse(ev.criado_em))
            ? ev.criado_em
            : new Date().toISOString(),
      }));

    const ultimoErroEvento = [...eventosValidos]
      .reverse()
      .find((ev) => ev.nivel === 'error' || ev.nivel === 'warn');

    const payloadUpdate = {
      ultimo_heartbeat: new Date().toISOString(),
      camera_online: cameraOnline,
      fila_offline_qtd: filaOfflineQtd,
    };

    if (daemonVersion) {
      payloadUpdate.daemon_version = daemonVersion;
    }
    if (daemonSha256) {
      payloadUpdate.daemon_sha256 = daemonSha256;
    }
    if (hostId) {
      payloadUpdate.host_id = hostId;
    }
    if (canalIndice !== null) {
      payloadUpdate.canal_indice = canalIndice;
    }
    if (gpioPin !== null) {
      payloadUpdate.gpio_pin = gpioPin;
    }
    if (telemetria) {
      payloadUpdate.telemetria = telemetria;
    }

    if (ultimoErroEvento) {
      payloadUpdate.ultimo_erro = `[${ultimoErroEvento.categoria.toUpperCase()}] ${ultimoErroEvento.mensagem}`;
      payloadUpdate.ultimo_erro_em = ultimoErroEvento.criado_em;
    } else if (limparErro) {
      payloadUpdate.ultimo_erro = null;
      payloadUpdate.ultimo_erro_em = null;
    }

    const supabaseAdmin = getSupabaseAdmin();
    let { error } = await supabaseAdmin
      .from('dispositivos')
      .update(payloadUpdate)
      .eq('id', dispositivo.id);

    // Fallback seguro caso a coluna V21 (`telemetria`) ainda não exista
    if (error && error.code === '42703' && telemetria) {
      const semTel = { ...payloadUpdate };
      delete semTel.telemetria;
      const fallbackTel = await supabaseAdmin
        .from('dispositivos')
        .update(semTel)
        .eq('id', dispositivo.id);
      error = fallbackTel.error;
    }

    // Fallback seguro caso as colunas V16 (`host_id`/`canal_indice`/`gpio_pin`) ainda não existam
    const temMetadadosHost = Boolean(hostId) || canalIndice !== null || gpioPin !== null;
    if (error && error.code === '42703' && temMetadadosHost) {
      const semHost = { ...payloadUpdate };
      delete semHost.telemetria;
      delete semHost.host_id;
      delete semHost.canal_indice;
      delete semHost.gpio_pin;
      const fallbackHost = await supabaseAdmin
        .from('dispositivos')
        .update(semHost)
        .eq('id', dispositivo.id);
      error = fallbackHost.error;
    }

    // Fallback seguro caso as colunas V15 (`daemon_version`/`daemon_sha256`) ainda não existam
    if (error && error.code === '42703' && (daemonVersion || daemonSha256)) {
      const semOta = { ...payloadUpdate };
      delete semOta.telemetria;
      delete semOta.host_id;
      delete semOta.canal_indice;
      delete semOta.gpio_pin;
      delete semOta.daemon_version;
      delete semOta.daemon_sha256;
      const fallbackOta = await supabaseAdmin
        .from('dispositivos')
        .update(semOta)
        .eq('id', dispositivo.id);
      error = fallbackOta.error;
    }

    // Fallback seguro caso as colunas V4 (`ultimo_erro`) ainda não tenham sido aplicadas
    if (error && error.code === '42703') {
      const fallback = await supabaseAdmin
        .from('dispositivos')
        .update({
          ultimo_heartbeat: payloadUpdate.ultimo_heartbeat,
          camera_online: cameraOnline,
          fila_offline_qtd: filaOfflineQtd,
        })
        .eq('id', dispositivo.id);
      error = fallback.error;
    }

    if (error && error.code !== '42703') {
      console.error('Erro ao salvar heartbeat do totem:', error);
    }

    if (eventosValidos.length > 0) {
      const { error: erroLogs } = await supabaseAdmin.from('totem_logs').insert(eventosValidos);
      if (erroLogs && erroLogs.code !== '42P01') {
        console.error('Erro ao gravar totem_logs:', erroLogs);
      }
    }

    // Recebe resultado de comando remoto executado pelo totem (se houver)
    const cmdRes = body?.command_result;
    if (cmdRes && isValidUuid(cmdRes.id)) {
      const statusFinal = cmdRes.status === 'failed' ? 'failed' : 'completed';
      const outputTexto = typeof cmdRes.output === 'string' ? cmdRes.output.slice(0, 8000) : '';
      const resultMeta = sanitizarResultMeta(cmdRes.meta);
      try {
        const updateCmd = {
          status: statusFinal,
          output: outputTexto,
          executed_at: new Date().toISOString(),
        };
        if (resultMeta) {
          updateCmd.result_meta = resultMeta;
        }
        let { error: errCmdRes } = await supabaseAdmin
          .from('totem_commands')
          .update(updateCmd)
          .eq('id', cmdRes.id.trim())
          .eq('dispositivo_id', dispositivo.id);

        if (errCmdRes && errCmdRes.code === '42703' && resultMeta) {
          delete updateCmd.result_meta;
          const retryRes = await supabaseAdmin
            .from('totem_commands')
            .update(updateCmd)
            .eq('id', cmdRes.id.trim())
            .eq('dispositivo_id', dispositivo.id);
          errCmdRes = retryRes.error;
        }
        if (errCmdRes && errCmdRes.code !== '42P01') {
          console.error('Erro ao salvar resultado de comando remoto:', errCmdRes);
        }
      } catch (err) {
        console.error('Exceção ao salvar resultado de comando remoto:', err);
      }
    }

    // Expira comandos presos > 15 min e busca próximo comando pendente para o totem executar
    let pendingCommand = null;
    try {
      const limiteExpiracao = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      await supabaseAdmin
        .from('totem_commands')
        .update({ status: 'expired' })
        .eq('dispositivo_id', dispositivo.id)
        .in('status', ['pending', 'running'])
        .lt('created_at', limiteExpiracao);

      let resCmd = await supabaseAdmin
        .from('totem_commands')
        .select('id, action, payload')
        .eq('dispositivo_id', dispositivo.id)
        .eq('status', 'pending')
        .gte('created_at', limiteExpiracao)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (resCmd.error && resCmd.error.code === '42703') {
        resCmd = await supabaseAdmin
          .from('totem_commands')
          .select('id, action')
          .eq('dispositivo_id', dispositivo.id)
          .eq('status', 'pending')
          .gte('created_at', limiteExpiracao)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
      }

      const cmdPendente = resCmd.data;
      if (!resCmd.error && cmdPendente) {
        const { error: errClaimCmd } = await supabaseAdmin
          .from('totem_commands')
          .update({ status: 'running' })
          .eq('id', cmdPendente.id)
          .eq('status', 'pending');
        if (!errClaimCmd) {
          pendingCommand = {
            id: cmdPendente.id,
            action: cmdPendente.action,
            payload:
              cmdPendente.payload && typeof cmdPendente.payload === 'object'
                ? cmdPendente.payload
                : {},
          };
        } else {
          console.error('Erro ao marcar comando remoto como running:', errClaimCmd);
        }
      }
    } catch (err) {
      console.error('Exceção ao consultar comandos remotos pendentes:', err);
    }

    // Consulta janela de Fast-Poll ativa (se migração 021 aplicada)
    let fastPollUntil = null;
    try {
      const { data: fpRow, error: fpErr } = await supabaseAdmin
        .from('dispositivos')
        .select('fast_poll_until')
        .eq('id', dispositivo.id)
        .maybeSingle();
      if (!fpErr && fpRow?.fast_poll_until && Date.parse(fpRow.fast_poll_until) > Date.now()) {
        fastPollUntil = fpRow.fast_poll_until;
      }
    } catch {
      // Ignora se coluna fast_poll_until ainda não existir
    }

    return NextResponse.json({
      ok: true,
      arena_ativa: dispositivo.arena_ativa,
      camera_url: dispositivo.camera_url || null,
      pending_command: pendingCommand,
      fast_poll_until: fastPollUntil,
    });
  } catch (err) {
    console.error('Erro em POST /api/totem/heartbeat:', err);
    return NextResponse.json({ error: 'Erro interno no heartbeat.' }, { status: 500 });
  }
}
