# Fox Replay — Checklist de Hardening do Raspberry Pi (Totem Edge)

Guia operacional copiável para endurecimento de rede, SSH, firewall, memória (`tmpfs` + ZRAM), permissões e configuração das câmeras IP nos totens Raspberry Pi OS (3B/3B+, 4 e 5) após executar `scripts/totem/install_totem.sh`.

> **Importante:** Antes de desabilitar autenticação por senha no SSH, confirme que sua chave pública (`~/.ssh/authorized_keys`) já foi instalada e testada em uma segunda sessão SSH ativa.

---

## 1. Desabilitar Roteamento entre Interfaces (`eth0` isolada)

Garante que as câmeras IP conectadas na interface cabeada `eth0` (cabo direto ou switch PoE na sub-rede `192.168.4.0/24`) nunca consigam rotear tráfego para a internet ou rede corporativa da arena (`wlan0`).

```bash
cat <<'EOF' | sudo tee /etc/sysctl.d/99-foxreplay-net.conf >/dev/null
net.ipv4.ip_forward = 0
net.ipv6.conf.all.forwarding = 0
EOF

sudo sysctl --system
sysctl net.ipv4.ip_forward
```

Saída esperada: `net.ipv4.ip_forward = 0`.

---

## 2. Firewall UFW (Bloqueio Padrão, SSH Restrito e Isolamento Multi-Câmera)

Instale o UFW, bloqueie todas as entradas por padrão, libere SSH apenas a partir da sub-rede/VPN administrativa, bloqueie explicitamente a porta `8080` do Kiosk para acesso externo e restrinja a `eth0` ao tráfego RTSP (`554` / `8554` TCP) entre o Raspberry Pi (`192.168.4.1`) e as até 4 câmeras do switch PoE (`192.168.4.137` a `192.168.4.140`):

```bash
sudo apt update && sudo apt install -y ufw

# Política padrão
sudo ufw default deny incoming
sudo ufw default allow outgoing

# SSH restrito ao IP ou sub-rede da VPN administrativa (substitua <IP_ADMIN_OU_VPN>)
sudo ufw allow from <IP_ADMIN_OU_VPN> to any port 22 proto tcp comment 'SSH Admin/VPN'

# Bloqueio explícito de acesso externo à porta 8080 (Kiosk opera apenas em 127.0.0.1:8080)
sudo ufw deny in to any port 8080 proto tcp comment 'Bloquear Kiosk 8080 externo'

# Rede isolada eth0 (Switch PoE): permitir saída RTSP apenas do Pi (192.168.4.1) para as câmeras 192.168.4.137..140
for cam_ip in 192.168.4.137 192.168.4.138 192.168.4.139 192.168.4.140; do
  sudo ufw allow out on eth0 from 192.168.4.1 to "$cam_ip" port 554 proto tcp comment "Camera RTSP 554 ($cam_ip)"
  sudo ufw allow out on eth0 from 192.168.4.1 to "$cam_ip" port 8554 proto tcp comment "Camera RTSP 8554 ($cam_ip)"
done

# Alternativa para arenas com mais de 4 canais na mesma sub-rede PoE isolada:
# sudo ufw allow out on eth0 from 192.168.4.1 to 192.168.4.0/24 port 554 proto tcp comment 'Cameras PoE RTSP 554'
# sudo ufw allow out on eth0 from 192.168.4.1 to 192.168.4.0/24 port 8554 proto tcp comment 'Cameras PoE RTSP 8554'

# Bloquear qualquer conexão iniciada pelas câmeras contra o Raspberry Pi
sudo ufw deny in on eth0 from 192.168.4.0/24 to any comment 'Bloquear conexoes iniciadas pelas cameras'

# Ativar e conferir regras
sudo ufw --force enable
sudo ufw status verbose
```

---

## 3. Configuração Obrigatória das Câmeras Hikvision (`DS-2CD1023G2-LIUF`)

Para garantir **0% de re-encoding no Raspberry Pi 3** (modo remux estrito `-c:v copy`) e previsibilidade total de RAM (`/dev/shm`), configure cada câmera no menu **Configuration → Video/Audio → Video** antes da ativação em campo:

| Parâmetro (Main Stream) | Valor Recomendado | Motivo Técnico |
| :--- | :--- | :--- |
| **Video Encoding** | `H.264` (Main Profile) | **Desativar H.264+ / Smart Codec** — GOP dinâmico longo quebra recortes `-c:v copy` de 2s. |
| **Resolution** | `1920x1080` (1080p) | Alinhado ao pipeline vertical 9:16 do `video-worker`. |
| **Frame Rate** | `30 fps` (ou `25 fps`) | Alinhado ao `-r 30` CFR do `video-worker`. |
| **Bitrate Type** | **Constant (CBR)** | Evita picos de memória em `/dev/shm` durante jogadas com muito movimento. |
| **Max. Bitrate** | **`3072 kbps`** (faixa `2500–3500`, teto `4096 kbps`) | Excelente nitidez em quadra mantendo pico de 4 câmeras `<= 151 MB` em `/dev/shm`. |
| **I Frame Interval (GOP)** | **`30`** (1s @ 30fps; máx. `60` = 2s) | Garante keyframe limpo no início de cada segmento `.ts` de 2s (zero frames cinzas). |
| **Audio Encoding** | **`AAC`** (`16 kHz` ou `48 kHz`, `64 kbps`) ou **Desligado** | Evita `G.711ulaw` de fábrica, que exigiria transcoding no Pi (o daemon descarta áudio não-AAC com `-an`). |
| **IPv4 Estático (`eth0` / Switch PoE)** | Cam 1: `192.168.4.137`<br>Cam 2: `192.168.4.138`<br>Cam 3: `192.168.4.139`<br>Cam 4: `192.168.4.140` | Máscara `255.255.255.0`, Gateway `192.168.4.1` (sem saída para internet). |

---

## 4. SSH Apenas por Chave Pública

Crie o arquivo drop-in `/etc/ssh/sshd_config.d/99-foxreplay.conf` desabilitando login por senha e root:

```bash
cat <<'EOF' | sudo tee /etc/ssh/sshd_config.d/99-foxreplay.conf >/dev/null
PasswordAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
KbdInteractiveAuthentication no
MaxAuthTries 3
X11Forwarding no
EOF

# Validar sintaxe antes de recarregar o serviço
sudo sshd -t && sudo systemctl reload ssh
```

---

## 5. Proteção contra Força Bruta (`fail2ban`) e Atualizações Automáticas (`unattended-upgrades`)

```bash
sudo apt update && sudo apt install -y fail2ban unattended-upgrades apt-listchanges

# Configurar jail sshd do fail2ban
cat <<'EOF' | sudo tee /etc/fail2ban/jail.d/foxreplay-sshd.local >/dev/null
[sshd]
enabled = true
port = ssh
maxretry = 3
findtime = 10m
bantime = 1h
EOF

sudo systemctl enable --now fail2ban
sudo fail2ban-client status sshd

# Habilitar atualizações automáticas de segurança
sudo dpkg-reconfigure -f noninteractive unattended-upgrades
sudo systemctl enable --now unattended-upgrades
```

---

## 6. Auditoria de Permissões, Memória (`tmpfs`/ZRAM), `systemd` e Portas Locais

Execute o bloco abaixo para auditar o estado final do totem em campo:

```bash
# 1. Conferir permissões de diretórios e credenciais
stat -c "%a %U:%G %n" /etc/foxreplay /etc/foxreplay/config.json /etc/foxreplay/totem.env /opt/foxreplay/totem_fox.py /dev/shm/fox_buffer /dev/shm/fox_work /var/lib/foxreplay/pendentes

# Esperado:
# 700 <user>:<user> /etc/foxreplay
# 600 <user>:<user> /etc/foxreplay/config.json
# 600 <user>:<user> /etc/foxreplay/totem.env
# 750 <user>:<user> /opt/foxreplay/totem_fox.py
# 750 <user>:<user> /dev/shm/fox_buffer
# 750 <user>:<user> /dev/shm/fox_work
# 750 <user>:<user> /var/lib/foxreplay/pendentes

# 2. Conferir /dev/shm (280M Kiosk ou 320M Headless), ZRAM ativo e zero swap em microSD
df -h /dev/shm
swapon --show
sysctl vm.swappiness

# 3. Confirmar NoNewPrivileges=true, KillMode=control-group e reinício automático no foxreplay.service
systemctl cat foxreplay.service | grep -E "NoNewPrivileges|Restart|KillMode|TimeoutStopSec"

# 4. Confirmar que nenhum processo ffmpeg usa encoder de vídeo/áudio (0% re-encoding)
ps aux | grep ffmpeg

# 5. Confirmar que o Kiosk escuta exclusivamente em 127.0.0.1:8080 (nunca 0.0.0.0:8080)
sudo ss -tulpn | grep 8080

# 6. Verificar status geral do serviço e ausência de OOM kills
sudo systemctl status foxreplay --no-pager
dmesg | grep -i oom || echo "Sem OOM kills"
```

---

## Checklist Rápido de Pré-Implantação

- [ ] `net.ipv4.ip_forward = 0` aplicado e verificado.
- [ ] UFW ativo com `deny incoming`, SSH restrito à VPN/IP admin, porta `8080` bloqueada externamente e `eth0` restrita às câmeras `192.168.4.137–140` (`554`/`8554`).
- [ ] Câmeras Hikvision configuradas em `H.264` (sem `H.264+`), `1080p@30fps`, `CBR 3072 kbps`, `GOP 30` e áudio `AAC` ou desligado.
- [ ] `/dev/shm` montado em `tmpfs` (`280M` Kiosk / `320M` Headless), `dphys-swapfile` desativado e `zramswap` (`256 MB`, `lz4`) ativo.
- [ ] `/etc/ssh/sshd_config.d/99-foxreplay.conf` validado com `sshd -t` e login por chave testado.
- [ ] `fail2ban` (jail `sshd`) e `unattended-upgrades` habilitados.
- [ ] `/etc/foxreplay` (`700`), `config.json` (`600`), `totem.env` (`600`), `NoNewPrivileges=true`, `KillMode=control-group` e `ss -tulpn` exibindo apenas `127.0.0.1:8080`.
