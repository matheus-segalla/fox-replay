export const CHANNEL_ACCENT_DOT = {
  1: 'bg-amber-400',
  2: 'bg-emerald-400',
  3: 'bg-blue-400',
  4: 'bg-purple-400',
  5: 'bg-red-400',
  6: 'bg-cyan-400',
  7: 'bg-lime-400',
  8: 'bg-pink-400',
};

export function limparTelefoneWhatsapp(tel) {
  const digitos = String(tel || '').replace(/\D/g, '');
  if (!digitos) return '';
  return digitos.startsWith('55') ? digitos : `55${digitos}`;
}

export function formatarTempoRelativo(isoDate) {
  if (!isoDate) return 'Sem heartbeat';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  return new Date(isoDate).toLocaleDateString('pt-BR');
}

export function avaliarSaudeTotem(disp) {
  if (!disp) return { status: 'sem_totem', label: 'Sem Totem' };
  const lastMs = disp.ultimo_heartbeat ? new Date(disp.ultimo_heartbeat).getTime() : 0;
  const online = lastMs > 0 && Date.now() - lastMs < 3 * 60 * 1000;
  if (!online) return { status: 'offline', label: lastMs ? 'Offline' : 'Aguardando Ping' };
  if (disp.camera_online === false) return { status: 'camera_off', label: 'Câmera Off' };
  return { status: 'online', label: 'Online' };
}

export function formatarHostCurto(hostId) {
  if (!hostId || typeof hostId !== 'string') return '';
  return hostId.length > 12 ? hostId.slice(0, 12) : hostId;
}

export function agruparQuadrasPorHost(quadras) {
  const lista = Array.isArray(quadras) ? quadras : [];
  const porHost = new Map();

  lista.forEach((quadra) => {
    const hostId = quadra.dispositivos?.[0]?.host_id || null;
    if (!hostId) return;
    if (!porHost.has(hostId)) porHost.set(hostId, []);
    porHost.get(hostId).push(quadra);
  });

  const gruposMulti = [];
  const hostsMultiSet = new Set();

  porHost.forEach((items, hostId) => {
    if (items.length >= 2) {
      hostsMultiSet.add(hostId);
      const ordenadas = [...items].sort((a, b) => {
        const ca = a.dispositivos?.[0]?.canal_indice ?? 99;
        const cb = b.dispositivos?.[0]?.canal_indice ?? 99;
        return ca - cb;
      });
      let online = 0;
      let alertas = 0;
      ordenadas.forEach((q) => {
        const st = avaliarSaudeTotem(q.dispositivos?.[0]).status;
        if (st === 'online') online += 1;
        else if (st === 'offline' || st === 'camera_off') alertas += 1;
      });
      gruposMulti.push({ hostId, quadras: ordenadas, online, alertas });
    }
  });

  if (gruposMulti.length === 0) {
    return { modoAgrupado: false, gruposMulti: [], individuais: lista };
  }

  gruposMulti.sort((a, b) => a.hostId.localeCompare(b.hostId));
  const individuais = lista.filter((q) => {
    const hostId = q.dispositivos?.[0]?.host_id || null;
    return !hostId || !hostsMultiSet.has(hostId);
  });

  return { modoAgrupado: true, gruposMulti, individuais };
}

export function analisarSaudeArena(arena, latestTotemRelease = null) {
  const quadras = arena.quadras || [];
  let online = 0;
  let offline = 0;
  let cameraOff = 0;
  let semTotem = 0;
  let filaOffline = 0;
  let desatualizados = 0;
  const contagemPorHost = new Map();

  quadras.forEach((q) => {
    const disp = q.dispositivos?.[0];
    if (!disp) {
      semTotem += 1;
      return;
    }
    if (disp.host_id) {
      contagemPorHost.set(disp.host_id, (contagemPorHost.get(disp.host_id) || 0) + 1);
    }
    if (disp.fila_offline_qtd > 0) filaOffline += disp.fila_offline_qtd;
    const saude = avaliarSaudeTotem(disp);
    if (saude.status === 'online') online += 1;
    else if (saude.status === 'camera_off') cameraOff += 1;
    else offline += 1;

    if (latestTotemRelease?.sha256) {
      const ok =
        disp.daemon_sha256 === latestTotemRelease.sha256 &&
        (!latestTotemRelease.version || disp.daemon_version === latestTotemRelease.version);
      if (!ok) desatualizados += 1;
    }
  });

  let hostsMultiCanal = 0;
  contagemPorHost.forEach((qtd) => {
    if (qtd >= 2) hostsMultiCanal += 1;
  });

  const pausada = arena.ativa === false;
  const temAlertaCritico = !pausada && (cameraOff > 0 || offline > 0);
  const temAtencao = !pausada && (filaOffline > 0 || desatualizados > 0 || semTotem > 0);
  const temAlerta = !pausada && (offline > 0 || cameraOff > 0 || filaOffline > 0);

  let severidade = 'ok';
  if (pausada) severidade = 'pausada';
  else if (temAlertaCritico) severidade = 'critico';
  else if (temAtencao) severidade = 'atencao';
  else if (quadras.length === 0) severidade = 'neutro';

  return {
    totalQuadras: quadras.length,
    online,
    offline,
    cameraOff,
    semTotem,
    filaOffline,
    desatualizados,
    temAlerta,
    severidade,
    hostsUnicos: contagemPorHost.size,
    hostsMultiCanal,
  };
}
