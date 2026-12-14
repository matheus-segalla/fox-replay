# Fox Replay — Checklist de Hardening do Raspberry Pi (Totem Edge)

Guia operacional copiável para endurecimento de rede, SSH, firewall e permissões nos totens Raspberry Pi OS (3B+, 4 e 5) após executar `scripts/totem/install_totem.sh`.

> **Importante:** Antes de desabilitar autenticação por senha no SSH, confirme que sua chave pública (`~/.ssh/authorized_keys`) já foi instalada e testada em uma segunda sessão SSH ativa.

---

## 1. Desabilitar Roteamento entre Interfaces (`eth0` isolada)

Garante que a câmera IP conectada na interface cabeada `eth0` (`192.168.4.0/24`) nunca consiga rotear tráfego para a internet ou rede corporativa da arena (`wlan0`).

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

## 2. Firewall UFW (Bloqueio Padrão, SSH Restrito e Isolamento da Câmera)

Instale o UFW, bloqueie todas as entradas por padrão, libere SSH apenas a partir da sub-rede/VPN administrativa, bloqueie explicitamente a porta `8080` do Kiosk para acesso externo e restrinja a `eth0` ao tráfego RTSP (`554` / `8554`) entre o Raspberry Pi (`192.168.4.1`) e a câmera (`192.168.4.137`):

```bash
sudo apt update && sudo apt install -y ufw

# Política padrão
sudo ufw default deny incoming
sudo ufw default allow outgoing

# SSH restrito ao IP ou sub-rede da VPN administrativa (substitua <IP_ADMIN_OU_VPN>)
sudo ufw allow from <IP_ADMIN_OU_VPN> to any port 22 proto tcp comment 'SSH Admin/VPN'

# Bloqueio explícito de acesso externo à porta 8080 (Kiosk opera apenas em 127.0.0.1:8080)
sudo ufw deny in to any port 8080 proto tcp comment 'Bloquear Kiosk 8080 externo'

# Rede isolada eth0 (192.168.4.0/24): permitir apenas comunicação RTSP entre Pi (192.168.4.1) e câmera (192.168.4.137)
sudo ufw allow out on eth0 from 192.168.4.1 to 192.168.4.137 port 554 proto tcp comment 'Camera RTSP 554'
sudo ufw allow out on eth0 from 192.168.4.1 to 192.168.4.137 port 8554 proto tcp comment 'Camera RTSP 8554'
sudo ufw deny in on eth0 from 192.168.4.0/24 to any comment 'Bloquear conexoes iniciadas pela camera'

# Ativar e conferir regras
sudo ufw --force enable
sudo ufw status verbose
```

---

## 3. SSH Apenas por Chave Pública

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

## 4. Proteção contra Força Bruta (`fail2ban`) e Atualizações Automáticas (`unattended-upgrades`)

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

## 5. Auditoria de Permissões, `systemd` e Portas Locais

Execute o bloco abaixo para auditar o estado final do totem em campo:

```bash
# 1. Conferir permissões de diretórios e credenciais
stat -c "%a %U:%G %n" /etc/foxreplay /etc/foxreplay/config.json /etc/foxreplay/totem.env /opt/foxreplay/totem_fox.py

# Esperado:
# 700 <user>:<user> /etc/foxreplay
# 600 <user>:<user> /etc/foxreplay/config.json
# 600 <user>:<user> /etc/foxreplay/totem.env
# 750 <user>:<user> /opt/foxreplay/totem_fox.py

# 2. Confirmar NoNewPrivileges=true e reinício automático no foxreplay.service
systemctl cat foxreplay.service | grep -E "NoNewPrivileges|Restart"

# 3. Confirmar que o Kiosk escuta exclusivamente em 127.0.0.1:8080 (nunca 0.0.0.0:8080)
sudo ss -tulpn | grep 8080

# 4. Verificar status geral do serviço
sudo systemctl status foxreplay --no-pager
```

---

## Checklist Rápido de Pré-Implantação

- [ ] `net.ipv4.ip_forward = 0` aplicado e verificado.
- [ ] UFW ativo com `deny incoming`, SSH restrito à VPN/IP admin, porta `8080` bloqueada externamente e `eth0` restrita a `192.168.4.137` (`554`/`8554`).
- [ ] `/etc/ssh/sshd_config.d/99-foxreplay.conf` validado com `sshd -t` e login por chave testado.
- [ ] `fail2ban` (jail `sshd`) e `unattended-upgrades` habilitados.
- [ ] `/etc/foxreplay` (`700`), `config.json` (`600`), `totem.env` (`600`), `NoNewPrivileges=true` e `ss -tulpn` exibindo apenas `127.0.0.1:8080`.
