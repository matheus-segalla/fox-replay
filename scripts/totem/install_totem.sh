#!/bin/bash
# ==============================================================================
# FOX REPLAY — Script de Instalação Segura para Raspberry Pi OS (v3.1 Cabeado)
# Suporta 1 a 4 câmeras IP + botões isolados em um único Raspberry Pi 3B/3B+/4/5
# Com Hardware Watchdog, NetGuard (auto-recovery Ethernet), NTP e SysHelper NOC
# ==============================================================================

set -euo pipefail

TARGET_USER="${SUDO_USER:-$(whoami)}"
FOX_WEB_URL="${FOX_WEB_URL:-https://www.foxreplay.com.br}"
FOX_CHANNELS="${FOX_CHANNELS:-1}"
FOX_HEADLESS="${FOX_HEADLESS:-0}"
FOX_NET_MODE="${FOX_NET_MODE:-lan-dhcp}"

usage() {
  cat <<'EOF'
Uso: bash install_totem.sh [--channels <1..4>] [--headless] [--net-mode <lan-dhcp|dual-eth|isolated-eth0>]

Opções:
  --channels <1..4>  Quantidade de canais/câmeras no Raspberry Pi (padrão: 1 ou $FOX_CHANNELS)
  --headless         Modo sem HDMI/Chromium Kiosk (ajusta gpu_mem=16 e /dev/shm=320M; ou $FOX_HEADLESS=1)
  --net-mode <modo>  Topologia de rede (padrão: lan-dhcp):
                       lan-dhcp      = 100% cabeado (eth0 recebe internet + câmeras IP na mesma LAN/switch PoE)
                       dual-eth      = eth0 internet (DHCP) + eth1/USB-Ethernet isolado (192.168.4.1/24) p/ câmeras
                       isolated-eth0 = legado Wi-Fi (wlan0 internet) + eth0 isolado (192.168.4.1/24) p/ câmeras
  -h, --help         Exibe esta ajuda
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --channels)
      if [ "$#" -lt 2 ]; then
        echo "❌ Erro: --channels exige um número entre 1 e 4." >&2
        exit 1
      fi
      FOX_CHANNELS="$2"
      shift 2
      ;;
    --channels=*)
      FOX_CHANNELS="${1#*=}"
      shift
      ;;
    --headless)
      FOX_HEADLESS="1"
      shift
      ;;
    --net-mode)
      if [ "$#" -lt 2 ]; then
        echo "❌ Erro: --net-mode exige lan-dhcp, dual-eth ou isolated-eth0." >&2
        exit 1
      fi
      FOX_NET_MODE="$2"
      shift 2
      ;;
    --net-mode=*)
      FOX_NET_MODE="${1#*=}"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "❌ Opção desconhecida: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! [[ "$FOX_CHANNELS" =~ ^[1-4]$ ]]; then
  echo "❌ FOX_CHANNELS inválido ('$FOX_CHANNELS'). Informe um inteiro entre 1 e 4." >&2
  exit 1
fi

if ! [[ "$FOX_HEADLESS" =~ ^[01]$ ]]; then
  echo "❌ FOX_HEADLESS inválido ('$FOX_HEADLESS'). Use 0 ou 1." >&2
  exit 1
fi

if ! [[ "$FOX_NET_MODE" =~ ^(lan-dhcp|dual-eth|isolated-eth0)$ ]]; then
  echo "❌ FOX_NET_MODE inválido ('$FOX_NET_MODE'). Use lan-dhcp, dual-eth ou isolated-eth0." >&2
  exit 1
fi

if [ "$FOX_HEADLESS" = "1" ]; then
  SHM_SIZE="320M"
else
  SHM_SIZE="280M"
fi

echo "🦊 Iniciando instalação do totem Fox Replay v3.1 (canais=${FOX_CHANNELS}, headless=${FOX_HEADLESS}, net=${FOX_NET_MODE}, /dev/shm=${SHM_SIZE})..."

# 1. Dependências de Vídeo, Serial, GPIO, Rede Cabeada, ZRAM e Kiosk (quando não headless)
APT_PKGS=(python3 python3-pip python3-serial python3-gpiozero ffmpeg curl ethtool)
if [ "$FOX_HEADLESS" = "0" ]; then
  APT_PKGS+=(chromium-browser unclutter)
fi

sudo apt update
sudo apt install -y "${APT_PKGS[@]}"

# zram-tools instalado separadamente para tolerar repositórios mínimos sem abortar
if ! sudo apt install -y zram-tools; then
  echo "⚠️ Pacote zram-tools indisponível neste repositório; seguindo sem ZRAM gerenciado."
fi

# 2. Bibliotecas Python
pip3 install requests pyserial --break-system-packages 2>/dev/null || pip3 install requests pyserial

# 3. Permissão para porta USB Serial (Arduino) e gerenciamento de Wi-Fi sem root (netdev)
sudo usermod -a -G dialout "$TARGET_USER" 2>/dev/null || true
sudo usermod -a -G netdev "$TARGET_USER" 2>/dev/null || true

# 4. Hardening de RAM (/dev/shm tmpfs idempotente) e proteção de microSD (sem swap em disco + ZRAM)
echo "🧠 Configurando /dev/shm (${SHM_SIZE}) de forma idempotente em /etc/fstab..."
SHM_FSTAB_LINE="tmpfs /dev/shm tmpfs defaults,noatime,nosuid,nodev,size=${SHM_SIZE} 0 0"
if [ -f /etc/fstab ]; then
  if grep -Eq '^[[:space:]]*[^#[:space:]]+[[:space:]]+/dev/shm([[:space:]]|$)' /etc/fstab; then
    sudo sed -i -E "s|^[[:space:]]*[^#[:space:]]+[[:space:]]+/dev/shm([[:space:]].*)?$|${SHM_FSTAB_LINE}|" /etc/fstab
  else
    cat <<EOF | sudo tee -a /etc/fstab >/dev/null

# fox-replay-shm (buffer circular e staging em RAM para proteger microSD)
${SHM_FSTAB_LINE}
EOF
  fi
  sudo mount -o remount /dev/shm >/dev/null 2>&1 || true
fi

# Desativar swap em microSD (dphys-swapfile) quando presente
if command -v dphys-swapfile >/dev/null 2>&1; then
  sudo dphys-swapfile swapoff >/dev/null 2>&1 || true
  sudo dphys-swapfile uninstall >/dev/null 2>&1 || true
fi
if systemctl list-unit-files dphys-swapfile.service >/dev/null 2>&1; then
  sudo systemctl disable --now dphys-swapfile.service >/dev/null 2>&1 || true
fi

# Configurar ZRAM (256 MB, lz4, vm.swappiness=10)
if [ -f /etc/default/zramswap ] || systemctl list-unit-files zramswap.service >/dev/null 2>&1; then
  cat <<'EOF' | sudo tee /etc/default/zramswap >/dev/null
# Configurado pelo Fox Replay (proteção anti-OOM sem escrita em microSD)
ALGO=lz4
SIZE=256
PRIORITY=100
EOF
  sudo systemctl enable zramswap.service >/dev/null 2>&1 || true
  sudo systemctl restart zramswap.service >/dev/null 2>&1 || true
  echo "✅ ZRAM configurado (256 MB, lz4)."
fi

cat <<'EOF' | sudo tee /etc/sysctl.d/99-foxreplay-zram.conf >/dev/null
vm.swappiness = 10
EOF
sudo sysctl -p /etc/sysctl.d/99-foxreplay-zram.conf >/dev/null 2>&1 || true

# 5. Pastas de trabalho com permissões restritas (sem chmod 777)
sudo mkdir -p /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay/pendentes /var/lib/foxreplay/sysops
sudo chown -R "$TARGET_USER:$TARGET_USER" /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay
sudo chmod 700 /etc/foxreplay
sudo chmod 750 /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay /var/lib/foxreplay/pendentes /var/lib/foxreplay/sysops

# 6. Copiar daemon, display e utilitários de sistema (NetGuard + SysHelper)
CURRENT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "$CURRENT_DIR/totem_fox.py" /opt/foxreplay/totem_fox.py
sudo cp "$CURRENT_DIR/display.html" /opt/foxreplay/display.html
sudo chown "$TARGET_USER:$TARGET_USER" /opt/foxreplay/totem_fox.py /opt/foxreplay/display.html
sudo chmod 750 /opt/foxreplay/totem_fox.py

if [ -f "$CURRENT_DIR/foxreplay-netguard.sh" ]; then
  sudo cp "$CURRENT_DIR/foxreplay-netguard.sh" /usr/local/sbin/foxreplay-netguard.sh
  sudo chown root:root /usr/local/sbin/foxreplay-netguard.sh
  sudo chmod 750 /usr/local/sbin/foxreplay-netguard.sh
fi
if [ -f "$CURRENT_DIR/foxreplay-syshelper.sh" ]; then
  sudo cp "$CURRENT_DIR/foxreplay-syshelper.sh" /usr/local/sbin/foxreplay-syshelper.sh
  sudo chown root:root /usr/local/sbin/foxreplay-syshelper.sh
  sudo chmod 750 /usr/local/sbin/foxreplay-syshelper.sh
fi

# 7. Baixar qrcode.min.js localmente para o display Kiosk funcionar 100% offline (com verificação SRI SHA-512)
echo "📦 Baixando biblioteca QRCode local para operação offline..."
QRCODE_SRI_SHA512="CNgIRecGo7nphbeZ04Sc13ka07paqdeTu0WR1IM4kNcpmBAUSHSQX0FslNhTDadL4O5SAGapGt4FodqL8My0mA=="
if curl -fsSL "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js" -o /tmp/qrcode.min.js; then
  QRCODE_HASH="$(openssl dgst -sha512 -binary /tmp/qrcode.min.js 2>/dev/null | openssl base64 -A 2>/dev/null || true)"
  if [ -n "$QRCODE_HASH" ] && [ "$QRCODE_HASH" = "$QRCODE_SRI_SHA512" ]; then
    sudo mv /tmp/qrcode.min.js /opt/foxreplay/qrcode.min.js
    sudo chown "$TARGET_USER:$TARGET_USER" /opt/foxreplay/qrcode.min.js
    echo "✅ qrcode.min.js verificado (SHA-512 SRI válido) e instalado."
  else
    rm -f /tmp/qrcode.min.js
    echo "⚠️ Falha na verificação de integridade SHA-512 (SRI) de qrcode.min.js ou openssl indisponível; arquivo descartado por segurança."
  fi
else
  rm -f /tmp/qrcode.min.js
  echo "⚠️ Não foi possível baixar qrcode.min.js agora; o display tentará fallback online com SRI."
fi

# 8. Arquivo de ambiente protegido (sem chaves Supabase!)
if [ ! -f /etc/foxreplay/totem.env ]; then
  cat <<EOF | sudo tee /etc/foxreplay/totem.env >/dev/null
FOX_WEB_URL=$FOX_WEB_URL
FOX_KIOSK_PORT=8080
FOX_BUFFER_DIR=/dev/shm/fox_buffer
FOX_GRAVACOES_DIR=/dev/shm/fox_work
FOX_OFFLINE_DIR=/var/lib/foxreplay/pendentes
EOF
  sudo chown "$TARGET_USER:$TARGET_USER" /etc/foxreplay/totem.env
  sudo chmod 600 /etc/foxreplay/totem.env
fi

# 8b. Seed inicial de config.json v3 quando FOX_CHANNELS > 1 e config ainda não existir
if [ "$FOX_CHANNELS" -gt 1 ] && [ ! -f /etc/foxreplay/config.json ]; then
  echo "🧩 Criando /etc/foxreplay/config.json v3 inicial para ${FOX_CHANNELS} canais (Zero-Touch sequencial)..."
  sudo python3 - "$FOX_CHANNELS" <<'PYEOF'
import json
import sys

count = int(sys.argv[1])
pins = [17, 27, 22, 23]
colors = ["#f59e0b", "#10b981", "#3b82f6", "#a855f7"]
channels = []
for idx in range(1, count + 1):
    channels.append({
        "channel_index": idx,
        "gpio_pin": pins[idx - 1],
        "quadra_id": None,
        "arena_id": None,
        "nome_quadra": f"Quadra {idx}",
        "token_autenticacao": None,
        "rtsp_url": None,
        "accent_color": colors[idx - 1],
    })

payload = {
    "schema_version": 3,
    "channels": channels,
}
with open("/etc/foxreplay/config.json", "w", encoding="utf-8") as fh:
    json.dump(payload, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
PYEOF
  sudo chown "$TARGET_USER:$TARGET_USER" /etc/foxreplay/config.json
  sudo chmod 600 /etc/foxreplay/config.json
fi

# 9. Serviço systemd do daemon Edge (com Type=notify + WatchdogSec=90s + NoNewPrivileges=true)
cat <<EOF | sudo tee /etc/systemd/system/foxreplay.service >/dev/null
[Unit]
Description=Fox Replay Edge Totem Daemon v3.1
After=network-online.target time-sync.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=notify
NotifyAccess=main
WatchdogSec=90s
OOMPolicy=continue
User=$TARGET_USER
WorkingDirectory=/opt/foxreplay
EnvironmentFile=/etc/foxreplay/totem.env
ExecStartPre=/bin/mkdir -p /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay/pendentes /var/lib/foxreplay/sysops
ExecStart=/usr/bin/python3 -u /opt/foxreplay/totem_fox.py
Restart=always
RestartSec=5
KillMode=control-group
TimeoutStopSec=10
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

# 9b. Blindagem contra queda de energia: Hardware Watchdog + Journald em RAM + fsck automático + NTP brasileiro
BOOT_CONFIG=""
BOOT_CMDLINE=""
if [ -f /boot/firmware/config.txt ]; then
  BOOT_CONFIG="/boot/firmware/config.txt"
  [ -f /boot/firmware/cmdline.txt ] && BOOT_CMDLINE="/boot/firmware/cmdline.txt"
elif [ -f /boot/config.txt ]; then
  BOOT_CONFIG="/boot/config.txt"
  [ -f /boot/cmdline.txt ] && BOOT_CMDLINE="/boot/cmdline.txt"
fi

if [ -n "$BOOT_CONFIG" ]; then
  if ! grep -Eq '^[[:space:]]*dtparam=watchdog=on' "$BOOT_CONFIG"; then
    echo "dtparam=watchdog=on" | sudo tee -a "$BOOT_CONFIG" >/dev/null
  fi
  if [ "$FOX_HEADLESS" = "0" ] && ! grep -Eq '^[[:space:]]*hdmi_force_hotplug=1' "$BOOT_CONFIG"; then
    echo "hdmi_force_hotplug=1" | sudo tee -a "$BOOT_CONFIG" >/dev/null
  fi
fi

if [ -n "$BOOT_CMDLINE" ]; then
  if ! grep -q "fsck.repair=yes" "$BOOT_CMDLINE"; then
    sudo sed -i 's/$/ fsck.mode=auto fsck.repair=yes/' "$BOOT_CMDLINE"
  fi
fi

sudo mkdir -p /etc/systemd/system.conf.d /etc/systemd/journald.conf.d /etc/systemd/timesyncd.conf.d

cat <<'EOF' | sudo tee /etc/systemd/system.conf.d/99-foxreplay-watchdog.conf >/dev/null
[Manager]
RuntimeWatchdogSec=30s
RebootWatchdogSec=2min
EOF

cat <<'EOF' | sudo tee /etc/systemd/journald.conf.d/99-foxreplay.conf >/dev/null
[Journal]
Storage=volatile
RuntimeMaxUse=32M
EOF
sudo systemctl restart systemd-journald >/dev/null 2>&1 || true

cat <<'EOF' | sudo tee /etc/systemd/timesyncd.conf.d/99-foxreplay-ntp.conf >/dev/null
[Time]
NTP=a.st1.ntp.br b.st1.ntp.br c.st1.ntp.br
FallbackNTP=pool.ntp.org time.cloudflare.com
EOF
sudo timedatectl set-ntp true >/dev/null 2>&1 || true
sudo systemctl enable --now systemd-timesyncd >/dev/null 2>&1 || true

# 10. Autostart resiliente do Chromium Kiosk (modo TV) ou ajuste de gpu_mem=16 (modo Headless)
USER_HOME="$(eval echo "~$TARGET_USER")"
AUTOSTART_DIR="$USER_HOME/.config/autostart"

if [ "$FOX_HEADLESS" = "0" ]; then
  cat <<'EOF' | sudo tee /opt/foxreplay/kiosk_launcher.sh >/dev/null
#!/bin/bash
# Supervisor simples do Chromium Kiosk: relança automaticamente se travar/fechar
while true; do
  chromium-browser --kiosk --noerrdialogs --disable-infobars \
    --autoplay-policy=no-user-gesture-required \
    --disable-dev-shm-usage --disable-gpu-compositing \
    --process-per-site --renderer-process-limit=1 --disk-cache-size=1 \
    http://127.0.0.1:8080/
  sleep 3
done
EOF
  sudo chown "$TARGET_USER:$TARGET_USER" /opt/foxreplay/kiosk_launcher.sh
  sudo chmod 750 /opt/foxreplay/kiosk_launcher.sh

  mkdir -p "$AUTOSTART_DIR"
  cat <<'EOF' > "$AUTOSTART_DIR/foxreplay-kiosk.desktop"
[Desktop Entry]
Type=Application
Name=Fox Replay Kiosk
Exec=/opt/foxreplay/kiosk_launcher.sh
X-GNOME-Autostart-enabled=true
EOF
  sudo chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR"
else
  echo "🖥️ Modo Headless ativo: autostart do Chromium Kiosk omitido."
  if [ -n "$BOOT_CONFIG" ]; then
    if grep -Eq '^[[:space:]]*gpu_mem=' "$BOOT_CONFIG"; then
      sudo sed -i -E 's|^[[:space:]]*gpu_mem=.*|gpu_mem=16|' "$BOOT_CONFIG"
    else
      echo "gpu_mem=16" | sudo tee -a "$BOOT_CONFIG" >/dev/null
    fi
    echo "✅ gpu_mem=16 configurado em ${BOOT_CONFIG} (requer reboot para liberar RAM da GPU)."
  fi
fi

sudo rm -f /var/lib/foxreplay/.reboot-request /var/lib/foxreplay/sysops/request.json

# 10b. Watcher systemd.path seguro para reboot remoto pelo NOC (retrocompatibilidade v3.0)
cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-reboot.service >/dev/null
[Unit]
Description=Fox Replay Safe Reboot Executor

[Service]
Type=oneshot
ExecStartPre=/bin/rm -f /var/lib/foxreplay/.reboot-request
ExecStart=/sbin/reboot
EOF

cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-reboot.path >/dev/null
[Unit]
Description=Fox Replay Safe Reboot Watcher

[Path]
PathExists=/var/lib/foxreplay/.reboot-request
Unit=foxreplay-reboot.service

[Install]
WantedBy=multi-user.target
EOF

# 10c. Privileged System Helper seguro (mantém NoNewPrivileges=true em foxreplay.service)
cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-syshelper.service >/dev/null
[Unit]
Description=Fox Replay Privileged System Helper (Allowlist)

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/foxreplay-syshelper.sh
EOF

cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-syshelper.path >/dev/null
[Unit]
Description=Fox Replay System Helper Request Watcher

[Path]
PathExists=/var/lib/foxreplay/sysops/request.json
Unit=foxreplay-syshelper.service

[Install]
WantedBy=multi-user.target
EOF

# 10d. NetGuard Timer (auto-recovery progressivo de internet cabeada + relógio a cada 60s)
cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-netguard.service >/dev/null
[Unit]
Description=Fox Replay Wired Network & Clock Auto-Recovery Guard
After=network.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/foxreplay-netguard.sh
EOF

cat <<'EOF' | sudo tee /etc/systemd/system/foxreplay-netguard.timer >/dev/null
[Unit]
Description=Executa Fox Replay NetGuard a cada 60 segundos

[Timer]
OnBootSec=75s
OnUnitActiveSec=60s
AccuracySec=5s
Persistent=false

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable foxreplay.service
sudo systemctl enable --now foxreplay-reboot.path
sudo systemctl enable --now foxreplay-syshelper.path
sudo systemctl enable --now foxreplay-netguard.timer

# 11. Desabilita economia de energia do Wi-Fi (se existir wlan0)
if [ -d /etc/NetworkManager/conf.d ]; then
  cat <<'EOF' | sudo tee /etc/NetworkManager/conf.d/wifi-powersave-off.conf >/dev/null
[connection]
wifi.powersave = 2
EOF
  sudo systemctl reload NetworkManager >/dev/null 2>&1 || true
fi
sudo iwconfig wlan0 power off >/dev/null 2>&1 || true

# 12. Configuração de Rede conforme FOX_NET_MODE (padrão: lan-dhcp 100% cabeado)
if [ "$FOX_NET_MODE" = "lan-dhcp" ]; then
  echo "🌐 Modo 100% cabeado (lan-dhcp): configurando eth0 com DHCP resiliente (gateway + câmeras na mesma LAN)..."
  if command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
    # Remove perfil antigo isolado sem gateway se existir
    sudo nmcli connection delete "fox-camera-eth0" >/dev/null 2>&1 || true
    # Ajusta conexão Ethernet ativa/padrão para reconexão infinita pós-queda de energia
    ETH_CON="$(nmcli -t -f NAME,TYPE connection show | awk -F: '$2=="802-3-ethernet"{print $1; exit}')"
    if [ -n "$ETH_CON" ]; then
      sudo nmcli connection modify "$ETH_CON" \
        connection.autoconnect yes \
        connection.autoconnect-retries 0 \
        ipv4.dhcp-timeout infinity \
        ipv4.never-default no >/dev/null 2>&1 || true
      echo "✅ Perfil Ethernet '${ETH_CON}' ajustado para reconexão infinita (autoconnect-retries=0, dhcp-timeout=infinity)."
    else
      sudo nmcli connection add type ethernet ifname eth0 con-name "fox-lan-eth0" \
        ipv4.method auto \
        ipv4.dhcp-timeout infinity \
        ipv4.never-default no \
        connection.autoconnect yes \
        connection.autoconnect-retries 0 >/dev/null 2>&1 || true
      sudo nmcli connection up "fox-lan-eth0" >/dev/null 2>&1 || true
      echo "✅ Perfil Ethernet 'fox-lan-eth0' (DHCP resiliente) criado."
    fi
  fi
elif [ "$FOX_NET_MODE" = "dual-eth" ]; then
  echo "🌐 Modo dual-eth: eth0 (internet DHCP) + interface secundária (eth1/USB) = 192.168.4.1/24 sem gateway..."
  SEC_ETH="$(ls /sys/class/net 2>/dev/null | grep -E '^(eth1|enx)' | head -n 1 || true)"
  if [ -n "$SEC_ETH" ] && command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
    sudo nmcli connection delete "fox-camera-sec" >/dev/null 2>&1 || true
    sudo nmcli connection add type ethernet ifname "$SEC_ETH" con-name "fox-camera-sec" \
      ipv4.method manual \
      ipv4.addresses 192.168.4.1/24 \
      ipv4.never-default yes \
      connection.autoconnect yes \
      connection.autoconnect-priority 100 >/dev/null
    sudo nmcli connection up "fox-camera-sec" >/dev/null 2>&1 || true
    echo "✅ Interface secundária '${SEC_ETH}' configurada em 192.168.4.1/24 (sem gateway)."
  else
    echo "⚠️ Nenhuma interface Ethernet secundária (eth1/enx*) detectada agora; conecte o adaptador USB-Ethernet e rode novamente se necessário."
  fi
else
  # Modo legado isolated-eth0 (Wi-Fi internet + eth0 câmera isolada)
  echo "🌐 Modo legado isolated-eth0: configurando eth0 (192.168.4.1/24 sem gateway) para câmera(s) IP..."
  if command -v nmcli >/dev/null 2>&1 && systemctl is-active --quiet NetworkManager; then
    sudo nmcli connection delete "fox-camera-eth0" >/dev/null 2>&1 || true
    sudo nmcli connection add type ethernet ifname eth0 con-name "fox-camera-eth0" \
      ipv4.method manual \
      ipv4.addresses 192.168.4.1/24 \
      ipv4.never-default yes \
      connection.autoconnect yes \
      connection.autoconnect-priority 100 >/dev/null
    sudo nmcli connection up "fox-camera-eth0" >/dev/null 2>&1 || true
    echo "✅ NetworkManager (nmcli) configurado: eth0 = 192.168.4.1/24 (sem gateway)."
  elif [ -f /etc/dhcpcd.conf ]; then
    if ! grep -q "fox-camera-eth0" /etc/dhcpcd.conf; then
      cat <<'EOF' | sudo tee -a /etc/dhcpcd.conf >/dev/null

# fox-camera-eth0 (câmera direta/switch PoE sem gateway para não conflitar com wlan0)
interface eth0
static ip_address=192.168.4.1/24
nogateway
EOF
      sudo systemctl restart dhcpcd >/dev/null 2>&1 || true
    fi
    echo "✅ dhcpcd configurado: eth0 = 192.168.4.1/24 (nogateway)."
  else
    echo "⚠️ Nem NetworkManager nem dhcpcd encontrados; configure eth0 manualmente."
  fi
fi

echo "✅ Instalação v3.1 concluída com sucesso para o usuário '$TARGET_USER'!"
echo "🛡️ Recursos ativos: Hardware Watchdog (30s) · Service Watchdog (90s) · NetGuard (60s) · SysHelper · Journald RAM · NTP BR"
echo "👉 Inicie agora com: sudo systemctl restart foxreplay"
echo "👉 Acompanhe logs com: sudo journalctl -u foxreplay -f"
