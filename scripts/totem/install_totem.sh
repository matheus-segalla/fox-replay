#!/bin/bash
# ==============================================================================
# FOX REPLAY — Script de Instalação Segura para Raspberry Pi OS (v3 Multi-Câmera)
# Suporta 1 a 4 câmeras IP + botões isolados em um único Raspberry Pi 3B/3B+/4/5
# ==============================================================================

set -euo pipefail

TARGET_USER="${SUDO_USER:-$(whoami)}"
FOX_WEB_URL="${FOX_WEB_URL:-https://www.foxreplay.com.br}"
FOX_CHANNELS="${FOX_CHANNELS:-1}"
FOX_HEADLESS="${FOX_HEADLESS:-0}"

usage() {
  cat <<'EOF'
Uso: bash install_totem.sh [--channels <1..4>] [--headless]

Opções:
  --channels <1..4>  Quantidade de canais/câmeras no Raspberry Pi (padrão: 1 ou $FOX_CHANNELS)
  --headless         Modo sem HDMI/Chromium Kiosk (ajusta gpu_mem=16 e /dev/shm=320M; ou $FOX_HEADLESS=1)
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

if [ "$FOX_HEADLESS" = "1" ]; then
  SHM_SIZE="320M"
else
  SHM_SIZE="280M"
fi

echo "🦊 Iniciando instalação do totem Fox Replay v3 (canais=${FOX_CHANNELS}, headless=${FOX_HEADLESS}, /dev/shm=${SHM_SIZE})..."

# 1. Dependências de Vídeo, Serial, GPIO, ZRAM e Kiosk (quando não headless)
APT_PKGS=(python3 python3-pip python3-serial python3-gpiozero ffmpeg curl)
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
sudo mkdir -p /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay/pendentes
sudo chown -R "$TARGET_USER:$TARGET_USER" /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay
sudo chmod 700 /etc/foxreplay
sudo chmod 750 /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay /var/lib/foxreplay/pendentes

# 6. Copiar daemon e display
CURRENT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "$CURRENT_DIR/totem_fox.py" /opt/foxreplay/totem_fox.py
sudo cp "$CURRENT_DIR/display.html" /opt/foxreplay/display.html
sudo chown "$TARGET_USER:$TARGET_USER" /opt/foxreplay/totem_fox.py /opt/foxreplay/display.html
sudo chmod 750 /opt/foxreplay/totem_fox.py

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

# 9. Serviço systemd do daemon Edge
cat <<EOF | sudo tee /etc/systemd/system/foxreplay.service >/dev/null
[Unit]
Description=Fox Replay Edge Totem Daemon v3
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=$TARGET_USER
WorkingDirectory=/opt/foxreplay
EnvironmentFile=/etc/foxreplay/totem.env
ExecStartPre=/bin/mkdir -p /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay/pendentes
ExecStart=/usr/bin/python3 -u /opt/foxreplay/totem_fox.py
Restart=always
RestartSec=5
KillMode=control-group
TimeoutStopSec=10
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

# 10. Autostart do Chromium Kiosk (modo TV) ou ajuste de gpu_mem=16 (modo Headless)
USER_HOME="$(eval echo "~$TARGET_USER")"
AUTOSTART_DIR="$USER_HOME/.config/autostart"

if [ "$FOX_HEADLESS" = "0" ]; then
  mkdir -p "$AUTOSTART_DIR"
  cat <<'EOF' > "$AUTOSTART_DIR/foxreplay-kiosk.desktop"
[Desktop Entry]
Type=Application
Name=Fox Replay Kiosk
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --autoplay-policy=no-user-gesture-required --disable-dev-shm-usage --disable-gpu-compositing --process-per-site --renderer-process-limit=1 --disk-cache-size=1 http://127.0.0.1:8080/
X-GNOME-Autostart-enabled=true
EOF
  sudo chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR"
else
  echo "🖥️ Modo Headless ativo: autostart do Chromium Kiosk omitido."
  BOOT_CONFIG=""
  if [ -f /boot/firmware/config.txt ]; then
    BOOT_CONFIG="/boot/firmware/config.txt"
  elif [ -f /boot/config.txt ]; then
    BOOT_CONFIG="/boot/config.txt"
  fi
  if [ -n "$BOOT_CONFIG" ]; then
    if grep -Eq '^[[:space:]]*gpu_mem=' "$BOOT_CONFIG"; then
      sudo sed -i -E 's|^[[:space:]]*gpu_mem=.*|gpu_mem=16|' "$BOOT_CONFIG"
    else
      echo "gpu_mem=16" | sudo tee -a "$BOOT_CONFIG" >/dev/null
    fi
    echo "✅ gpu_mem=16 configurado em ${BOOT_CONFIG} (requer reboot para liberar RAM da GPU)."
  fi
fi

sudo rm -f /var/lib/foxreplay/.reboot-request

# 10b. Watcher systemd.path seguro para reboot remoto pelo NOC (mantém NoNewPrivileges=true em foxreplay.service)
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

sudo systemctl daemon-reload
sudo systemctl enable foxreplay.service
sudo systemctl enable --now foxreplay-reboot.path

# 11. Desabilita economia de energia do Wi-Fi (evita wlan0 dormir após queda do roteador)
if [ -d /etc/NetworkManager/conf.d ]; then
  cat <<'EOF' | sudo tee /etc/NetworkManager/conf.d/wifi-powersave-off.conf >/dev/null
[connection]
wifi.powersave = 2
EOF
  sudo systemctl reload NetworkManager >/dev/null 2>&1 || true
fi
sudo iwconfig wlan0 power off >/dev/null 2>&1 || true

# 12. Rede isolada eth0 para câmera(s) IP (Plug & Play: Pi = 192.168.4.1, Câmeras = 192.168.4.137..140)
# Configurado SEM gateway padrão no eth0 para manter a internet 100% no Wi-Fi (wlan0)
echo "🌐 Configurando rede isolada eth0 (192.168.4.1/24 sem gateway) para câmera(s) IP..."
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
  echo "⚠️ Nem NetworkManager nem dhcpcd encontrados; configure eth0 manualmente para 192.168.4.1/24 sem gateway."
fi

echo "✅ Instalação v3 concluída com sucesso para o usuário '$TARGET_USER'!"
if [ "$FOX_CHANNELS" -eq 1 ]; then
  echo "👉 Câmera IP padrão esperada no cabo eth0: 192.168.4.137 (gateway 192.168.4.1)"
else
  echo "👉 Câmeras IP esperadas no switch PoE (eth0): 192.168.4.137 até 192.168.4.$((136 + FOX_CHANNELS)) (Pi = 192.168.4.1)"
fi
echo "👉 Inicie agora com: sudo systemctl restart foxreplay"
echo "👉 Acompanhe logs com: sudo journalctl -u foxreplay -f"
