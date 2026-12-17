#!/bin/bash
# ==============================================================================
# FOX REPLAY — NetGuard (Auto-Recovery Progressivo de Rede Cabeada & Relógio)
# Executado como root a cada 60s via foxreplay-netguard.timer.
# Prioriza conexão cabeada (eth0/eth1/enx*), sincroniza relógio sem RTC e
# aplica escada de recuperação com proteção anti-bootloop.
# ==============================================================================

set -uo pipefail

ENV_FILE="/etc/foxreplay/totem.env"
FOX_WEB_URL="https://www.foxreplay.com.br"
if [ -f "$ENV_FILE" ]; then
  # Lê apenas FOX_WEB_URL sem executar código arbitrário
  PARSED_URL="$(grep -E '^FOX_WEB_URL=' "$ENV_FILE" | head -n 1 | cut -d'=' -f2- | tr -d '\r"'\'' ')"
  if [ -n "$PARSED_URL" ]; then
    FOX_WEB_URL="${PARSED_URL%/}"
  fi
fi

STATE_FAILS_FILE="/run/foxreplay-netguard-fails"
LAST_REBOOT_FILE="/var/lib/foxreplay/.last-net-reboot"
REBOOT_COOLDOWN_SEC=3600
WORK_DIR="/dev/shm/fox_work"

log() {
  echo "[foxreplay-netguard] $(date -u '+%Y-%m-%dT%H:%M:%SZ') $*"
}

# 1. Detecta interface cabeada principal (com rota padrão ou primeira eth*/en*)
detect_primary_eth() {
  local def_if=""
  def_if="$(ip route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
  if [ -n "$def_if" ] && [[ "$def_if" =~ ^(eth|en) ]]; then
    echo "$def_if"
    return
  fi
  for cand in /sys/class/net/eth* /sys/class/net/en*; do
    [ -e "$cand" ] || continue
    basename "$cand"
    return
  done
  echo "eth0"
}

# 2. Testa conectividade HTTP(S) real até o servidor Fox Replay
check_connectivity() {
  # Aceita qualquer resposta HTTP válida (2xx/3xx/4xx) como prova de internet ativa
  local http_code
  http_code="$(curl -sS -I --connect-timeout 5 --max-time 8 -o /dev/null -w '%{http_code}' "${FOX_WEB_URL}/" 2>/dev/null || echo "000")"
  if [[ "$http_code" =~ ^[234][0-9][0-9]$ ]]; then
    return 0
  fi
  # Se falhou por erro de relógio/TLS (curl exit 60), testa sem validar cert apenas para saber se há rede e corrigir relógio
  http_code="$(curl -sS -I -k --connect-timeout 5 --max-time 8 -o /dev/null -w '%{http_code}' "${FOX_WEB_URL}/" 2>/dev/null || echo "000")"
  if [[ "$http_code" =~ ^[234][0-9][0-9]$ ]]; then
    log "Servidor alcançável porém TLS falhou — tentando sincronizar relógio..."
    sync_clock_if_needed 1
    http_code="$(curl -sS -I --connect-timeout 5 --max-time 8 -o /dev/null -w '%{http_code}' "${FOX_WEB_URL}/" 2>/dev/null || echo "000")"
    if [[ "$http_code" =~ ^[234][0-9][0-9]$ ]]; then
      return 0
    fi
  fi
  return 1
}

# 3. Sincronização resiliente de relógio (NTP + fallback HTTP Date)
sync_clock_if_needed() {
  local force="${1:-0}"
  local synced="no"
  if command -v timedatectl >/dev/null 2>&1; then
    synced="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo "no")"
  fi
  if [ "$synced" = "yes" ] && [ "$force" != "1" ]; then
    return 0
  fi

  if command -v timedatectl >/dev/null 2>&1; then
    timedatectl set-ntp true >/dev/null 2>&1 || true
  fi

  # Fallback HTTP Date (funciona mesmo se firewall da arena bloquear UDP/123)
  local date_hdr
  date_hdr="$(curl -sS -I -k --connect-timeout 4 --max-time 6 "${FOX_WEB_URL}/" 2>/dev/null | grep -i '^date:' | head -n 1 | cut -d':' -f2- | tr -d '\r' | sed 's/^ *//')"
  if [ -n "$date_hdr" ]; then
    local remote_epoch local_epoch diff_sec
    remote_epoch="$(date -u -d "$date_hdr" +%s 2>/dev/null || echo "")"
    local_epoch="$(date -u +%s)"
    if [ -n "$remote_epoch" ]; then
      diff_sec=$(( remote_epoch - local_epoch ))
      [ "$diff_sec" -lt 0 ] && diff_sec=$(( -diff_sec ))
      if [ "$diff_sec" -gt 120 ]; then
        if date -u -s "$date_hdr" >/dev/null 2>&1; then
          log "Relógio ajustado via HTTP Date (diferença anterior: ${diff_sec}s): $date_hdr"
        fi
      fi
    fi
  fi
}

# 4. Verifica se há gravação ativa recente em /dev/shm/fox_work (para não interromper lance)
is_recording_active() {
  if [ -d "$WORK_DIR" ]; then
    local recent
    recent="$(find "$WORK_DIR" -maxdepth 2 -type f -mmin -1 2>/dev/null | head -n 1 || true)"
    if [ -n "$recent" ]; then
      return 0
    fi
  fi
  return 1
}

# --- EXECUÇÃO PRINCIPAL ---
if check_connectivity; then
  if [ -f "$STATE_FAILS_FILE" ]; then
    prev_fails="$(cat "$STATE_FAILS_FILE" 2>/dev/null || echo "0")"
    if [ "${prev_fails:-0}" -gt 0 ]; then
      log "Conectividade restabelecida após ${prev_fails} ciclo(s) offline."
    fi
    rm -f "$STATE_FAILS_FILE"
  fi
  sync_clock_if_needed 0
  exit 0
fi

# Incrementa contador de falhas consecutivas (1 por minuto)
fails=0
if [ -f "$STATE_FAILS_FILE" ]; then
  fails="$(cat "$STATE_FAILS_FILE" 2>/dev/null || echo "0")"
  [[ "$fails" =~ ^[0-9]+$ ]] || fails=0
fi
fails=$(( fails + 1 ))
echo "$fails" > "$STATE_FAILS_FILE"

ETH_IF="$(detect_primary_eth)"
CARRIER="$(cat "/sys/class/net/${ETH_IF}/carrier" 2>/dev/null || echo "0")"
log "Sem conectividade com ${FOX_WEB_URL} (falha #${fails}, iface=${ETH_IF}, carrier=${CARRIER})."

# Nível 1 (1..2 min): renovar conexão / DHCP sem derrubar link
if [ "$fails" -le 2 ]; then
  if command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
    nmcli networking on >/dev/null 2>&1 || true
    if [ "$CARRIER" = "1" ]; then
      nmcli device reapply "$ETH_IF" >/dev/null 2>&1 || nmcli device connect "$ETH_IF" >/dev/null 2>&1 || true
    else
      nmcli device connect "$ETH_IF" >/dev/null 2>&1 || true
    fi
    # Fallback se houver wlan0 configurado em modo legado
    if [ -d /sys/class/net/wlan0 ]; then
      iw dev wlan0 set power_save off >/dev/null 2>&1 || true
      nmcli device connect wlan0 >/dev/null 2>&1 || true
    fi
  elif command -v dhcpcd >/dev/null 2>&1; then
    dhcpcd -n "$ETH_IF" >/dev/null 2>&1 || true
  fi
  exit 0
fi

# Nível 2 (3..5 min): reciclar interface cabeada + limpar ARP stale
if [ "$fails" -le 5 ]; then
  log "Nível 2: reciclando interface cabeada ${ETH_IF} e limpando tabela ARP..."
  ip neigh flush dev "$ETH_IF" >/dev/null 2>&1 || true
  if command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
    nmcli device disconnect "$ETH_IF" >/dev/null 2>&1 || true
    sleep 2
    nmcli device connect "$ETH_IF" >/dev/null 2>&1 || true
  else
    ip link set "$ETH_IF" down >/dev/null 2>&1 || true
    sleep 3
    ip link set "$ETH_IF" up >/dev/null 2>&1 || true
    command -v dhcpcd >/dev/null 2>&1 && dhcpcd -n "$ETH_IF" >/dev/null 2>&1 || true
  fi
  exit 0
fi

# Nível 3 (6..14 min): reiniciar serviço de rede (em 6 e 10 min)
if [ "$fails" -lt 15 ]; then
  if [ "$fails" -eq 6 ] || [ "$fails" -eq 10 ]; then
    log "Nível 3: reiniciando gerenciador de rede..."
    if systemctl is-active --quiet NetworkManager; then
      systemctl restart NetworkManager >/dev/null 2>&1 || true
    elif systemctl is-active --quiet dhcpcd; then
      systemctl restart dhcpcd >/dev/null 2>&1 || true
    fi
    if systemctl is-active --quiet systemd-resolved; then
      systemctl restart systemd-resolved >/dev/null 2>&1 || true
    fi
  fi
  exit 0
fi

# Nível 4 (>= 15 min offline contínuo): reboot limpo com trava anti-bootloop (1x por hora)
now_epoch="$(date -u +%s)"
last_reboot_epoch=0
if [ -f "$LAST_REBOOT_FILE" ]; then
  last_reboot_epoch="$(cat "$LAST_REBOOT_FILE" 2>/dev/null || echo "0")"
  [[ "$last_reboot_epoch" =~ ^[0-9]+$ ]] || last_reboot_epoch=0
fi

if [ $(( now_epoch - last_reboot_epoch )) -lt "$REBOOT_COOLDOWN_SEC" ]; then
  log "Nível 4: reboot de emergência em cooldown anti-bootloop (aguardando rede da arena voltar)."
  exit 0
fi

if is_recording_active; then
  log "Nível 4: gravação ativa detectada; adiando reboot de emergência."
  exit 0
fi

mkdir -p /var/lib/foxreplay
echo "$now_epoch" > "$LAST_REBOOT_FILE"
rm -f "$STATE_FAILS_FILE"
log "Nível 4: 15+ minutos sem conectividade. Executando reboot limpo de emergência..."
sync
/sbin/reboot
