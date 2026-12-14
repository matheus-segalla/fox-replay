import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { autenticarTotem } from '@/lib/totemAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';

const NIVEIS_VALIDOS = new Set(['error', 'warn', 'info']);
const CATEGORIAS_VALIDAS = new Set(['camera', 'upload', 'serial', 'heartbeat', 'sistema']);
const MAX_DETALHES_BYTES = 4096;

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
    const { dispositivo, errorResponse } = await autenticarTotem(request);
    if (errorResponse) return errorResponse;

    const rl = await verificarRateLimit(request, {
      chave: 'totem_heartbeat_post',
      identificador: dispositivo.id,
      limite: 15,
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

    // Fallback seguro caso as colunas V16 (`host_id`/`canal_indice`/`gpio_pin`) ainda não existam
    const temMetadadosHost = Boolean(hostId) || canalIndice !== null || gpioPin !== null;
    if (error && error.code === '42703' && temMetadadosHost) {
      const semHost = { ...payloadUpdate };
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
      try {
        const { error: errCmdRes } = await supabaseAdmin
          .from('totem_commands')
          .update({
            status: statusFinal,
            output: outputTexto,
            executed_at: new Date().toISOString(),
          })
          .eq('id', cmdRes.id.trim())
          .eq('dispositivo_id', dispositivo.id);
        if (errCmdRes && errCmdRes.code !== '42P01') {
          console.error('Erro ao salvar resultado de comando remoto:', errCmdRes);
        }
      } catch (err) {
        console.error('Exceção ao salvar resultado de comando remoto:', err);
      }
    }

    // Busca próximo comando pendente (janela de 15 min) para o totem executar
    let pendingCommand = null;
    try {
      const limiteExpiracao = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: cmdPendente, error: errCmd } = await supabaseAdmin
        .from('totem_commands')
        .select('id, action')
        .eq('dispositivo_id', dispositivo.id)
        .eq('status', 'pending')
        .gte('created_at', limiteExpiracao)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!errCmd && cmdPendente) {
        const { error: errClaimCmd } = await supabaseAdmin
          .from('totem_commands')
          .update({ status: 'running' })
          .eq('id', cmdPendente.id)
          .eq('status', 'pending');
        if (!errClaimCmd) {
          pendingCommand = { id: cmdPendente.id, action: cmdPendente.action };
        } else {
          console.error('Erro ao marcar comando remoto como running:', errClaimCmd);
        }
      }
    } catch (err) {
      console.error('Exceção ao consultar comandos remotos pendentes:', err);
    }

    return NextResponse.json({
      ok: true,
      arena_ativa: dispositivo.arena_ativa,
      camera_url: dispositivo.camera_url || null,
      pending_command: pendingCommand,
    });
  } catch (err) {
    console.error('Erro em POST /api/totem/heartbeat:', err);
    return NextResponse.json({ error: 'Erro interno no heartbeat.' }, { status: 500 });
  }
}
