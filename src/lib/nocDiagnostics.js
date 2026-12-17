/**
 * Motor de Diagnóstico Inteligente & Parser CLI Seguro do NOC Fox Replay.
 * Fornece:
 * 1. Diagnóstico em 1 frase ("o que pode ter ocorrido") + ação prática + comando/prompt sugerido.
 * 2. Parser determinístico de prompts seguros no Terminal Remoto (sem shell arbitrário).
 */

export function formatarUptimeCurto(segundos) {
  const s = Number(segundos);
  if (!Number.isFinite(s) || s < 0) return null;
  if (s < 60) return `${Math.floor(s)}s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const remMin = min % 60;
  if (h < 24) return remMin > 0 ? `${h}h ${remMin}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const remH = h % 24;
  return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}

const REGRAS_TEXTO_ERRO = [
  {
    match: /401\s*unauthorized|unauthorized|authentication\s*failed|invalid\s*credentials|wrong\s*password/i,
    resumo: 'A câmera recusou o usuário ou senha configurados na URL RTSP.',
    acao: 'Revise a senha em Editar RTSP e teste novamente a conexão da câmera.',
    prompt: 'test-camera',
    action: 'test_camera',
    payload: {},
    buttonLabel: 'Testar Câmera',
    severidade: 'critico',
  },
  {
    match: /404\s*not\s*found|stream\s*not\s*found|connection\s*refused|invalid\s*data\s*found/i,
    resumo: 'A câmera respondeu na rede, mas a porta RTSP (554) ou o caminho do stream está incorreto.',
    acao: 'Escaneie as câmeras na rede cabeada e confira o caminho RTSP (ex.: /stream1 ou /Streaming/Channels/101).',
    prompt: 'scan-cameras',
    action: 'scan_cameras',
    payload: {},
    buttonLabel: 'Escanear Câmeras',
    severidade: 'critico',
  },
  {
    match: /no\s*route\s*to\s*host|host\s*unreachable|network\s*is\s*unreachable|connection\s*timed\s*out|timed\s*out|handshake\s*rtsp\s*travado/i,
    resumo: 'O Raspberry Pi não alcança a câmera IP na rede cabeada — ela pode estar sem PoE/energia ou mudou de IP.',
    acao: 'Escaneie a rede para descobrir o IP atual da câmera e reinicie a captura.',
    prompt: 'scan-cameras',
    action: 'scan_cameras',
    payload: {},
    buttonLabel: 'Escanear Câmeras',
    severidade: 'critico',
  },
  {
    match: /stream\s*rtsp\s*congelado|processo\s*encerrado|processo\s*n[aã]o\s*iniciado|falha\s*na\s*c[aâ]mera|nenhum\s*segmento/i,
    resumo: 'O fluxo de vídeo da câmera travou ou oscilou na rede local.',
    acao: 'Reinicie a captura da câmera e tire uma foto ao vivo para confirmar imagem limpa.',
    prompt: 'restart-camera',
    action: 'restart_camera',
    payload: {},
    buttonLabel: 'Reiniciar Câmera',
    severidade: 'critico',
  },
  {
    match: /requesttimetooskewed|certificate\s*is\s*not\s*yet\s*valid|certificate\s*has\s*expired|ssl.*verify\s*failed|x509/i,
    resumo: 'O relógio do Raspberry Pi ficou atrasado após queda de energia, bloqueando envios seguros (HTTPS/R2).',
    acao: 'Sincronize o relógio NTP do Pi e force o reenvio da fila offline.',
    prompt: 'sync-clock',
    action: 'sync_clock',
    payload: {},
    buttonLabel: 'Sincronizar Relógio',
    severidade: 'critico',
  },
  {
    match: /http\s*401|http\s*403|acesso\s*recusado|token\s*inv[aá]lido|token\s*revogado/i,
    resumo: 'O token de autenticação do totem foi revogado/rotacionado ou a arena está pausada.',
    acao: 'Verifique se a arena está ativa; se o token foi revogado, rotacione ou re-pareie o canal.',
    prompt: 'status',
    action: 'status',
    payload: {},
    buttonLabel: 'Ver Saúde',
    severidade: 'critico',
  },
  {
    match: /http\s*429|rate\s*limit|muitas\s*requisi/i,
    resumo: 'O totem atingiu temporariamente o limite de requisições por minuto do servidor.',
    acao: 'Nenhuma ação urgente necessária — o backoff automático normaliza em instantes.',
    prompt: 'status',
    action: 'status',
    payload: {},
    buttonLabel: 'Confirmar Saúde',
    severidade: 'atencao',
  },
  {
    match: /no\s*space\s*left|disk\s*full|acima\s*de\s*85%|oom|cannot\s*allocate\s*memory/i,
    resumo: 'O armazenamento local ou buffer de RAM (/dev/shm) ficou quase cheio.',
    acao: 'Inspecione a fila offline e execute o Auto-Fix para limpar arquivos órfãos e drenar a fila.',
    prompt: 'autofix',
    action: 'self_heal',
    payload: {},
    buttonLabel: 'Rodar Auto-Fix',
    severidade: 'critico',
  },
  {
    match: /sem\s*resposta\s*do\s*noc|connectionerror|name\s*or\s*service\s*not\s*known|temporary\s*failure\s*in\s*name\s*resolution|sem\s*conex[aã]o/i,
    resumo: 'Houve oscilação na internet ou DNS da arena durante a comunicação com o servidor.',
    acao: 'Execute o diagnóstico de rede cabeada ou renove a conexão/DHCP do Raspberry Pi.',
    prompt: 'diag-network',
    action: 'diag_network',
    payload: {},
    buttonLabel: 'Diagnóstico Rede',
    severidade: 'atencao',
  },
  {
    match: /serial|arduino|ttyusb|ttyacm/i,
    resumo: 'A conexão USB com o botão físico (Arduino) oscilou ou foi desconectada.',
    acao: 'Consulte os logs recentes do serviço e, se não reconectar sozinho, cheque o cabo USB na quadra.',
    prompt: 'logs 80',
    action: 'logs',
    payload: { source: 'daemon', lines: 80 },
    buttonLabel: 'Ver Logs',
    severidade: 'atencao',
  },
  {
    match: /n[aã]o\s*[eé]\s*aac|audio_codec|capturando\s*sem\s*[aá]udio/i,
    resumo: 'A câmera está enviando áudio fora do padrão AAC; o totem gravou sem áudio para poupar CPU.',
    acao: 'Altere o codec de áudio da câmera IP para AAC (ou desative o áudio na câmera).',
    prompt: 'test-camera',
    action: 'test_camera',
    payload: {},
    buttonLabel: 'Testar Câmera',
    severidade: 'info',
  },
  {
    match: /syshelper|reboot\.path\s*n[aã]o\s*instalado|nonewprivileges/i,
    resumo: 'Este Raspberry Pi ainda não tem os serviços auxiliares v3.1 (SysHelper/NetGuard) instalados no SO.',
    acao: 'Rode install_totem.sh uma única vez neste Pi para habilitar comandos privilegiados seguros e auto-recovery.',
    prompt: 'status',
    action: 'status',
    payload: {},
    buttonLabel: 'Ver Versão',
    severidade: 'atencao',
  },
  {
    match: /under-?voltage|subtens[aã]o|throttl/i,
    resumo: 'A fonte de alimentação ou injetor PoE entregou tensão abaixo do necessário ao Raspberry Pi.',
    acao: 'Troque a fonte/cabo por 5V/3A real e consulte os logs de energia/kernel.',
    prompt: 'logs power',
    action: 'logs',
    payload: { source: 'power', lines: 80 },
    buttonLabel: 'Logs Energia',
    severidade: 'critico',
  },
];

/**
 * Analisa uma mensagem de erro ou saída de comando e retorna diagnóstico em 1 frase + ação + prompt.
 */
export function diagnosticarTextoErro(texto) {
  const bruto = String(texto || '').trim();
  if (!bruto) return null;

  for (const regra of REGRAS_TEXTO_ERRO) {
    if (regra.match.test(bruto)) {
      return {
        resumo: regra.resumo,
        acao: regra.acao,
        prompt: regra.prompt,
        action: regra.action,
        payload: regra.payload,
        buttonLabel: regra.buttonLabel,
        severidade: regra.severidade,
      };
    }
  }

  return {
    resumo: 'Ocorreu uma falha operacional neste totem que precisa de inspeção rápida.',
    acao: 'Execute o Auto-Fix para diagnosticar e corrigir automaticamente ou consulte os últimos logs.',
    prompt: 'autofix',
    action: 'self_heal',
    payload: {},
    buttonLabel: 'Rodar Auto-Fix',
    severidade: 'atencao',
  };
}

/**
 * Avalia o estado completo de um dispositivo (status, último erro, fila e telemetria cabeada/hardware)
 * e retorna o diagnóstico mais relevante em 1 frase + botão/prompt sugerido (ou null se 100% saudável).
 */
export function diagnosticarDispositivo(disp, saude) {
  if (!disp) return null;
  const tel = disp.telemetria && typeof disp.telemetria === 'object' ? disp.telemetria : null;

  // 1. Totem Offline (>3 min sem heartbeat)
  if (saude?.status === 'offline') {
    return {
      resumo: 'O Raspberry Pi parou de responder — possível queda de energia na arena, cabo de rede solto ou internet fora.',
      acao: 'Aguarde o auto-recovery (2–5 min); se persistir, peça ao gestor para checar energia e o cabo de rede no switch.',
      prompt: 'diag-network',
      action: 'diag_network',
      payload: {},
      buttonLabel: 'Enfileirar Diag. Rede',
      severidade: 'critico',
    };
  }

  // 2. Câmera Offline (com Pi Online)
  if (saude?.status === 'camera_off') {
    const porErro = disp.ultimo_erro ? diagnosticarTextoErro(disp.ultimo_erro) : null;
    if (porErro && porErro.prompt !== 'autofix') {
      return porErro;
    }
    return {
      resumo: 'O Pi está online, mas perdeu o vídeo da câmera IP (possível câmera desligada, sem PoE ou IP alterado).',
      acao: 'Escaneie as câmeras na rede cabeada ou execute o Auto-Fix para reconectar a captura.',
      prompt: 'autofix',
      action: 'self_heal',
      payload: {},
      buttonLabel: 'Rodar Auto-Fix',
      severidade: 'critico',
    };
  }

  // 3. Alertas críticos de telemetria de hardware/energia/rede cabeada
  if (tel?.undervoltage_now || tel?.undervoltage_past) {
    return {
      resumo: 'Subtensão elétrica detectada — a fonte ou PoE está entregando energia insuficiente ao Raspberry Pi.',
      acao: 'Substitua a fonte por 5V/3A de qualidade e confira os eventos de energia no kernel.',
      prompt: 'logs power',
      action: 'logs',
      payload: { source: 'power', lines: 80 },
      buttonLabel: 'Logs Energia',
      severidade: 'critico',
    };
  }

  if (tel?.clock_synced === false) {
    return {
      resumo: 'O relógio do Raspberry Pi está dessincronizado (comum após queda de luz), podendo bloquear uploads.',
      acao: 'Sincronize o relógio NTP agora pelo terminal remoto.',
      prompt: 'sync-clock',
      action: 'sync_clock',
      payload: {},
      buttonLabel: 'Sincronizar Relógio',
      severidade: 'critico',
    };
  }

  if (tel?.eth_carrier === false || (typeof tel?.eth_speed_mbps === 'number' && tel.eth_speed_mbps > 0 && tel.eth_speed_mbps <= 10)) {
    return {
      resumo: 'O cabo de rede Ethernet está degradado (10 Mbps) ou com perda de link físico no switch.',
      acao: 'Rode o diagnóstico de rede e revise a crimpagem/porta do switch na arena.',
      prompt: 'diag-network',
      action: 'diag_network',
      payload: {},
      buttonLabel: 'Diagnóstico Rede',
      severidade: 'atencao',
    };
  }

  if (typeof tel?.cpu_temp_c === 'number' && tel.cpu_temp_c >= 78) {
    return {
      resumo: `Temperatura da CPU elevada (${tel.cpu_temp_c}°C), com risco de lentidão ou travamento.`,
      acao: 'Verifique a ventilação da caixa do Raspberry Pi na quadra e acompanhe a saúde.',
      prompt: 'status',
      action: 'status',
      payload: {},
      buttonLabel: 'Ver Saúde',
      severidade: 'atencao',
    };
  }

  if (
    (typeof tel?.disk_used_pct === 'number' && tel.disk_used_pct >= 85) ||
    (typeof tel?.shm_used_pct === 'number' && tel.shm_used_pct >= 85)
  ) {
    return {
      resumo: 'O armazenamento local ou buffer de RAM (/dev/shm) está acima de 85% de uso.',
      acao: 'Inspecione a fila offline e rode o Auto-Fix para liberar espaço com segurança.',
      prompt: 'queue',
      action: 'list_offline_queue',
      payload: {},
      buttonLabel: 'Ver Fila Offline',
      severidade: 'atencao',
    };
  }

  // 4. Último erro registrado
  if (disp.ultimo_erro) {
    return diagnosticarTextoErro(disp.ultimo_erro);
  }

  // 5. Fila offline acumulada
  if ((disp.fila_offline_qtd || 0) > 0) {
    return {
      resumo: `Existem ${disp.fila_offline_qtd} vídeo(s) salvos na fila offline aguardando envio para a nuvem.`,
      acao: 'Acione o reenvio imediato da fila ou liste os arquivos pendentes.',
      prompt: 'flush-queue',
      action: 'flush_offline_queue',
      payload: {},
      buttonLabel: 'Reenviar Fila',
      severidade: 'atencao',
    };
  }

  return null;
}

export const CLI_HELP_TEXT = [
  'Comandos seguros disponíveis no Terminal Remoto Fox Replay:',
  '  autofix                          Runbook completo de diagnóstico e auto-correção',
  '  status                           Saúde do Pi (CPU, RAM, disco, Ethernet, canais)',
  '  snapshot                         Captura foto JPEG ao vivo da câmera da quadra',
  '  test-camera                      Ping + FFprobe na câmera RTSP do canal',
  '  scan-cameras                     Escaneia rede cabeada procurando câmeras (porta 554)',
  '  diag-network                     Diagnóstico completo Ethernet, gateway, câmeras e servidor',
  '  recover-network                  Renova interface Ethernet / DHCP e limpa ARP',
  '  ping <ip-privado>                Testa ping em IP da LAN (ex.: ping 192.168.1.1)',
  '  logs [linhas] [fonte]            Logs (fonte: daemon | network | power | kiosk; ex.: logs 120 power)',
  '  test-replay                      Grava e envia um replay de teste ponta a ponta',
  '  queue                            Lista vídeos pendentes e em quarentena',
  '  flush-queue                      Força envio imediato da fila offline',
  '  retry-quarantine                 Move vídeos da quarentena de volta para envio',
  '  clear-queue                      Apaga vídeos pendentes da fila offline (destrutivo)',
  '  restart-camera                   Reinicia captura FFmpeg desta quadra',
  '  restart-kiosk                    Reinicia tela TV Kiosk sem parar gravações',
  '  sync-clock                       Sincroniza relógio NTP / HTTP Date',
  '  update-ota                       Atualiza código do totem via OTA oficial',
  '  rollback-ota                     Restaura versão OTA anterior (.bak)',
  '  restart-service                  Reinicia serviço foxreplay no Pi',
  '  reboot                           Reinicia o Raspberry Pi (requer confirmação)',
].join('\n');

export const CLI_SUGESTOES = [
  'autofix',
  'status',
  'snapshot',
  'test-camera',
  'scan-cameras',
  'diag-network',
  'recover-network',
  'logs 100',
  'logs power',
  'logs network',
  'test-replay',
  'queue',
  'flush-queue',
  'restart-camera',
  'restart-kiosk',
  'sync-clock',
  'help',
];

/**
 * Interpreta um prompt digitado no Terminal Remoto do NOC e converte em ação segura da allowlist.
 */
export function interpretarPromptCli(entrada) {
  const limpo = String(entrada || '').trim();
  if (!limpo) return { error: 'Digite um comando ou "help" para ver a lista.' };

  const partes = limpo.split(/\s+/);
  const cmd = partes[0].toLowerCase();
  const args = partes.slice(1);

  if (cmd === 'help' || cmd === '?') {
    return { help: true, text: CLI_HELP_TEXT };
  }

  const mapaSimples = {
    autofix: 'self_heal',
    'self-heal': 'self_heal',
    self_heal: 'self_heal',
    status: 'status',
    saude: 'status',
    snapshot: 'capture_snapshot',
    foto: 'capture_snapshot',
    capture_snapshot: 'capture_snapshot',
    'test-camera': 'test_camera',
    test_camera: 'test_camera',
    'scan-cameras': 'scan_cameras',
    scan_cameras: 'scan_cameras',
    'diag-network': 'diag_network',
    diag_network: 'diag_network',
    'recover-network': 'recover_network',
    recover_network: 'recover_network',
    'reconnect-wifi': 'reconnect_wifi',
    reconnect_wifi: 'reconnect_wifi',
    'test-replay': 'trigger_test_replay',
    trigger_test_replay: 'trigger_test_replay',
    queue: 'list_offline_queue',
    'list-queue': 'list_offline_queue',
    list_offline_queue: 'list_offline_queue',
    'flush-queue': 'flush_offline_queue',
    flush_offline_queue: 'flush_offline_queue',
    'retry-quarantine': 'retry_quarantine',
    retry_quarantine: 'retry_quarantine',
    'clear-queue': 'clear_offline_queue',
    clear_offline_queue: 'clear_offline_queue',
    'restart-camera': 'restart_camera',
    restart_camera: 'restart_camera',
    'restart-kiosk': 'restart_kiosk',
    restart_kiosk: 'restart_kiosk',
    'sync-clock': 'sync_clock',
    sync_clock: 'sync_clock',
    'update-ota': 'update_totem',
    update_totem: 'update_totem',
    'rollback-ota': 'rollback_ota',
    rollback_ota: 'rollback_ota',
    'restart-service': 'restart_service',
    restart_service: 'restart_service',
    reboot: 'reboot',
  };

  if (mapaSimples[cmd]) {
    return { action: mapaSimples[cmd], payload: {} };
  }

  if (cmd === 'logs') {
    let source = 'daemon';
    let lines = 80;
    for (const arg of args) {
      const lower = arg.toLowerCase();
      if (/^\d+$/.test(lower)) {
        lines = Math.max(20, Math.min(250, Number.parseInt(lower, 10)));
      } else if (['daemon', 'network', 'power', 'kiosk'].includes(lower)) {
        source = lower;
      } else {
        return { error: `Argumento inválido em logs: "${arg}". Use: logs [20..250] [daemon|network|power|kiosk].` };
      }
    }
    return { action: 'logs', payload: { source, lines } };
  }

  if (cmd === 'ping') {
    const host = args[0] || '';
    if (!/^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/.test(host)) {
      return { error: 'Use um IP privado da rede local. Exemplo: ping 192.168.1.1 ou ping 192.168.4.137' };
    }
    return { action: 'ping_host', payload: { host } };
  }

  return {
    error: `Comando "${cmd}" não reconhecido. Digite "help" para ver os comandos seguros disponíveis.`,
  };
}
