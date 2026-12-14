#!/bin/bash
# ==============================================================================
# FOX REPLAY — Script de Instalação Segura para Raspberry Pi OS (v2)
# ==============================================================================

set -euo pipefail

echo "🦊 Iniciando instalação do totem Fox Replay v2..."

TARGET_USER="${SUDO_USER:-$(whoami)}"
FOX_WEB_URL="${FOX_WEB_URL:-https://www.foxreplay.com.br}"

# 1. Dependências de Vídeo, Serial, GPIO e Kiosk
sudo apt update
sudo apt install -y python3 python3-pip python3-serial python3-gpiozero ffmpeg chromium-browser unclutter curl

# 2. Bibliotecas Python
pip3 install requests pyserial --break-system-packages 2>/dev/null || pip3 install requests pyserial

# 3. Permissão para porta USB Serial (Arduino) e gerenciamento de Wi-Fi sem root (netdev)
sudo usermod -a -G dialout "$TARGET_USER" 2>/dev/null || true
sudo usermod -a -G netdev "$TARGET_USER" 2>/dev/null || true

# 4. Pastas de trabalho com permissões restritas (sem chmod 777)
sudo mkdir -p /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /tmp/fox_replays /var/lib/foxreplay/pendentes
sudo chown -R "$TARGET_USER:$TARGET_USER" /etc/foxreplay /opt/foxreplay /dev/shm/fox_buffer /tmp/fox_replays /var/lib/foxreplay
sudo chmod 700 /etc/foxreplay
sudo chmod 750 /dev/shm/fox_buffer /tmp/fox_replays /var/lib/foxreplay

# 5. Copiar daemon e display
CURRENT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "$CURRENT_DIR/totem_fox.py" /opt/foxreplay/totem_fox.py
sudo cp "$CURRENT_DIR/display.html" /opt/foxreplay/display.html
sudo chown "$TARGET_USER:$TARGET_USER" /opt/foxreplay/totem_fox.py /opt/foxreplay/display.html
sudo chmod 750 /opt/foxreplay/totem_fox.py

# 6. Baixar qrcode.min.js localmente para o display Kiosk funcionar 100% offline (com verificação SRI SHA-512)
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

# 7. Arquivo de ambiente protegido (sem chaves Supabase!)
if [ ! -f /etc/foxreplay/totem.env ]; then
  cat <<EOF | sudo tee /etc/foxreplay/totem.env >/dev/null
FOX_WEB_URL=$FOX_WEB_URL
FOX_KIOSK_PORT=8080
FOX_OFFLINE_DIR=/var/lib/foxreplay/pendentes
EOF
  sudo chown "$TARGET_USER:$TARGET_USER" /etc/foxreplay/totem.env
  sudo chmod 600 /etc/foxreplay/totem.env
fi

# 8. Serviço systemd do daemon Edge
cat <<EOF | sudo tee /etc/systemd/system/foxreplay.service >/dev/null
[Unit]
Description=Fox Replay Edge Totem Daemon v2
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=$TARGET_USER
WorkingDirectory=/opt/foxreplay
EnvironmentFile=/etc/foxreplay/totem.env
ExecStartPre=/bin/mkdir -p /dev/shm/fox_buffer /tmp/fox_replays /var/lib/foxreplay/pendentes
ExecStart=/usr/bin/python3 -u /opt/foxreplay/totem_fox.py
Restart=always
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

# 9. Autostart do Chromium Kiosk apontando para o microservidor local 127.0.0.1:8080
USER_HOME="$(eval echo "~$TARGET_USER")"
AUTOSTART_DIR="$USER_HOME/.config/autostart"
mkdir -p "$AUTOSTART_DIR"
cat <<EOF > "$AUTOSTART_DIR/foxreplay-kiosk.desktop"
[Desktop Entry]
Type=Application
Name=Fox Replay Kiosk
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --autoplay-policy=no-user-gesture-required http://127.0.0.1:8080/
X-GNOME-Autostart-enabled=true
EOF
sudo chown -R "$TARGET_USER:$TARGET_USER" "$AUTOSTART_DIR"

sudo rm -f /var/lib/foxreplay/.reboot-request

# 8b. Watcher systemd.path seguro para reboot remoto pelo NOC (mantém NoNewPrivileges=true em foxreplay.service)
cat <<EOF | sudo tee /etc/systemd/system/foxreplay-reboot.service >/dev/null
[Unit]
Description=Fox Replay Safe Reboot Executor

[Service]
Type=oneshot
ExecStartPre=/bin/rm -f /var/lib/foxreplay/.reboot-request
ExecStart=/sbin/reboot
EOF

cat <<EOF | sudo tee /etc/systemd/system/foxreplay-reboot.path >/dev/null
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

# 10. Desabilita economia de energia do Wi-Fi (evita wlan0 dormir após queda do roteador)
if [ -d /etc/NetworkManager/conf.d ]; then
  cat <<EOF | sudo tee /etc/NetworkManager/conf.d/wifi-powersave-off.conf >/dev/null
[connection]
wifi.powersave = 2
EOF
  sudo systemctl reload NetworkManager >/dev/null 2>&1 || true
fi
sudo iwconfig wlan0 power off >/dev/null 2>&1 || true

# 11. Rede isolada eth0 para câmera IP direta (Plug & Play: Pi = 192.168.4.1, Câmera = 192.168.4.137)
# Configurado SEM gateway padrão no eth0 para manter a internet 100% no Wi-Fi (wlan0)
echo "🌐 Configurando rede isolada eth0 (192.168.4.1/24 sem gateway) para câmera direta..."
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
    cat <<EOF | sudo tee -a /etc/dhcpcd.conf >/dev/null

# fox-camera-eth0 (câmera direta sem gateway para não conflitar com wlan0)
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

echo "✅ Instalação v2 concluída com sucesso para o usuário '$TARGET_USER'!"
echo "👉 Câmera IP padrão esperada no cabo eth0: 192.168.4.137 (gateway 192.168.4.1)"
echo "👉 Inicie agora com: sudo systemctl restart foxreplay"
echo "👉 Acompanhe logs com: sudo journalctl -u foxreplay -f"
