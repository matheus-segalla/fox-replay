#!/bin/bash
# ==============================================================================
# FOX REPLAY — Privileged System Helper Seguro (foxreplay-syshelper)
# Acionado por foxreplay-syshelper.path quando /var/lib/foxreplay/sysops/request.json
# é gravado pelo daemon Edge (que mantém NoNewPrivileges=true e zero sudo).
# Executa EXCLUSIVAMENTE ações da allowlist estrita de sistema operacional.
# ==============================================================================

set -uo pipefail

SYSOPS_DIR="/var/lib/foxreplay/sysops"
REQ_FILE="${SYSOPS_DIR}/request.json"
RES_FILE="${SYSOPS_DIR}/result.json"

[ -f "$REQ_FILE" ] || exit 0

exec /usr/bin/python3 - "$REQ_FILE" "$RES_FILE" <<'PYEOF'
import json
import os
import pwd
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

req_path = Path(sys.argv[1])
res_path = Path(sys.argv[2])

REGEX_CRED_RTSP = re.compile(r"(rtsps?://)([^:@/\s]+):([^@/\s]+)@", re.IGNORECASE)
REGEX_TOKEN = re.compile(r"fox_tok_[0-9a-fA-F]+")
REGEX_URL_SECRET = re.compile(r"(X-Amz-Signature|X-Amz-Credential|token)=[^&\s\"']+", re.IGNORECASE)


def sanitizar(texto):
    s = REGEX_CRED_RTSP.sub(r"\1***:***@", str(texto or ""))
    s = REGEX_URL_SECRET.sub(r"\1=***", s)
    s = REGEX_TOKEN.sub("fox_tok_***", s)
    return s


def rodar(cmd, timeout=15):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        out = (r.stdout or "").strip()
        err = (r.stderr or "").strip()
        return r.returncode, out, err
    except FileNotFoundError:
        return 127, "", f"Utilitário indisponível: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"Timeout ({timeout}s) ao executar {cmd[0]}"
    except Exception as exc:
        return 1, "", str(exc)


def detectar_eth_principal():
    rc, out, _ = rodar(["ip", "route", "show", "default"], timeout=5)
    if rc == 0 and out:
        partes = out.split()
        for i, p in enumerate(partes):
            if p == "dev" and i + 1 < len(partes) and partes[i + 1].startswith(("eth", "en")):
                return partes[i + 1]
    for cand in sorted(Path("/sys/class/net").glob("*")):
        if cand.name.startswith(("eth", "en")):
            return cand.name
    return "eth0"


def ler_fox_web_url():
    env_file = Path("/etc/foxreplay/totem.env")
    if env_file.exists():
        for linha in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            if linha.startswith("FOX_WEB_URL="):
                val = linha.split("=", 1)[1].strip().strip('"').strip("'").rstrip("/")
                if val.startswith("http"):
                    return val
    return "https://www.foxreplay.com.br"


def escrever_resultado(req_id, status, output, meta=None):
    payload = {
        "id": req_id,
        "status": status,
        "output": sanitizar(output)[:7500],
        "meta": meta or {},
        "completed_at": datetime.now(timezone.utc).isoformat(),
    }
    tmp = res_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    os.chmod(tmp, 0o644)
    os.replace(tmp, res_path)
    # Preserva ownership do diretório pai para que o daemon possa ler/limpar
    try:
        st = res_path.parent.stat()
        os.chown(res_path, st.st_uid, st.st_gid)
    except Exception:
        pass


# Lê e remove o arquivo de requisição imediatamente (evita loop no systemd.path)
try:
    raw_bytes = req_path.read_bytes()
    req_path.unlink(missing_ok=True)
    if len(raw_bytes) > 8192:
        raise ValueError("Requisição syshelper excede 8 KB.")
    req = json.loads(raw_bytes.decode("utf-8"))
    req_id = str(req.get("id") or "").strip()[:64]
    action = str(req.get("action") or "").strip()
    if not req_id or not action:
        raise ValueError("Campos id/action ausentes.")
except Exception as err:
    escrever_resultado("invalid", "failed", f"Requisição inválida: {err}")
    sys.exit(0)

try:
    if action == "reboot":
        escrever_resultado(
            req_id,
            "completed",
            "Reinício seguro aceito pelo foxreplay-syshelper. Reiniciando Raspberry Pi em 2 segundos...",
        )
        subprocess.Popen(
            ["/bin/sh", "-c", "sleep 2 && /bin/sync && /sbin/reboot"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )

    elif action in ("recover_network", "reconnect_wifi"):
        eth_if = detectar_eth_principal()
        linhas = [f"=== Interface Cabeada Principal: {eth_if} ==="]
        rodar(["ip", "neigh", "flush", "dev", eth_if], timeout=5)

        rc_nm, _, _ = rodar(["systemctl", "is-active", "NetworkManager"], timeout=5)
        if rc_nm == 0:
            rc1, o1, e1 = rodar(["nmcli", "device", "reapply", eth_if], timeout=15)
            if rc1 != 0:
                rc1, o1, e1 = rodar(["nmcli", "device", "connect", eth_if], timeout=15)
            linhas.append(f"nmcli ({eth_if}): {o1 or e1 or 'OK'} (rc={rc1})")
            if action == "reconnect_wifi" and Path("/sys/class/net/wlan0").exists():
                rodar(["iw", "dev", "wlan0", "set", "power_save", "off"], timeout=5)
                rcw, ow, ew = rodar(["nmcli", "device", "connect", "wlan0"], timeout=15)
                linhas.append(f"nmcli (wlan0): {ow or ew or 'OK'} (rc={rcw})")
        else:
            rc_dh, odh, edh = rodar(["dhcpcd", "-n", eth_if], timeout=15)
            linhas.append(f"dhcpcd ({eth_if}): {odh or edh or 'OK'} (rc={rc_dh})")

        for titulo, cmd in [
            ("Endereços IP", ["ip", "-br", "addr"]),
            ("Rotas", ["ip", "route", "show", "default"]),
            ("Link Ethernet", ["ethtool", eth_if]),
        ]:
            _, o, e = rodar(cmd, timeout=8)
            texto = o or e or "(vazio)"
            if titulo == "Link Ethernet" and o:
                filtradas = [
                    ln.strip()
                    for ln in o.splitlines()
                    if any(k in ln for k in ("Speed:", "Duplex:", "Link detected:", "Auto-negotiation:"))
                ]
                texto = "\n".join(filtradas) or texto[:400]
            linhas.append(f"=== {titulo} ===\n{texto}")

        escrever_resultado(req_id, "completed", "\n\n".join(linhas))

    elif action == "sync_clock":
        linhas = []
        rodar(["timedatectl", "set-ntp", "true"], timeout=8)
        rodar(["systemctl", "restart", "systemd-timesyncd"], timeout=10)
        time.sleep(2)

        rc_s, synced, _ = rodar(["timedatectl", "show", "-p", "NTPSynchronized", "--value"], timeout=5)
        if synced.strip() != "yes":
            url = ler_fox_web_url()
            rc_c, out_c, _ = rodar(["curl", "-sS", "-I", "-k", "--connect-timeout", "4", "--max-time", "6", f"{url}/"], timeout=10)
            date_hdr = ""
            if rc_c == 0:
                for ln in out_c.splitlines():
                    if ln.lower().startswith("date:"):
                        date_hdr = ln.split(":", 1)[1].strip()
                        break
            if date_hdr:
                rc_d, _, err_d = rodar(["date", "-u", "-s", date_hdr], timeout=5)
                if rc_d == 0:
                    linhas.append(f"Relógio ajustado via HTTP Date ({url}): {date_hdr}")
                else:
                    linhas.append(f"Falha ao ajustar data via HTTP Date: {err_d}")
            else:
                linhas.append("NTP ainda sincronizando; cabeçalho HTTP Date indisponível.")
        else:
            linhas.append("NTP sincronizado com sucesso via systemd-timesyncd.")

        _, td_out, td_err = rodar(["timedatectl", "status"], timeout=5)
        linhas.append(f"=== timedatectl ===\n{td_out or td_err}")
        escrever_resultado(req_id, "completed", "\n\n".join(linhas))

    elif action == "restart_kiosk":
        rc_svc, _, _ = rodar(["systemctl", "list-unit-files", "foxreplay-kiosk.service"], timeout=5)
        if rc_svc == 0:
            rc_r, o_r, e_r = rodar(["systemctl", "restart", "foxreplay-kiosk.service"], timeout=15)
            if rc_r == 0:
                escrever_resultado(req_id, "completed", "Serviço foxreplay-kiosk.service reiniciado com sucesso.")
                sys.exit(0)
        # Fallback: encerra Chromium para o supervisor/wrapper relançar automaticamente
        rodar(["pkill", "-f", "chromium"], timeout=5)
        escrever_resultado(
            req_id,
            "completed",
            "Sinal de reinício enviado ao Chromium Kiosk (a gravação das quadras não foi interrompida).",
        )

    elif action == "diag_system":
        eth_if = detectar_eth_principal()
        linhas = []
        for titulo, cmd in [
            ("Energia / Throttling (vcgencmd)", ["vcgencmd", "get_throttled"]),
            ("Relógio / NTP", ["timedatectl", "status"]),
            (f"Ethernet ({eth_if})", ["ethtool", eth_if]),
            ("Interfaces IP", ["ip", "-br", "addr"]),
            ("Rota Padrão", ["ip", "route"]),
        ]:
            _, o, e = rodar(cmd, timeout=8)
            texto = o or e or "(vazio)"
            if titulo.startswith("Ethernet") and o:
                filtradas = [
                    ln.strip()
                    for ln in o.splitlines()
                    if any(k in ln for k in ("Speed:", "Duplex:", "Link detected:", "Auto-negotiation:"))
                ]
                texto = "\n".join(filtradas) or texto[:500]
            linhas.append(f"=== {titulo} ===\n{texto}")

        rc_dm, dm_out, dm_err = rodar(["dmesg", "-T"], timeout=8)
        if rc_dm == 0 and dm_out:
            padrao = re.compile(r"under-?voltage|throttl|eth0|eth1|link is|oom|killed process|ttyUSB|ttyACM|ext4-fs error", re.IGNORECASE)
            relevantes = [ln for ln in dm_out.splitlines() if padrao.search(ln)][-40:]
            linhas.append("=== Kernel (Energia / Rede / USB / SD) ===\n" + ("\n".join(relevantes) or "Nenhum evento crítico no kernel."))
        else:
            linhas.append(f"=== Kernel ===\n{dm_err or 'Indisponível.'}")

        escrever_resultado(req_id, "completed", "\n\n".join(linhas))

    else:
        escrever_resultado(req_id, "failed", f"Ação syshelper não permitida: {action}")
except Exception as exc:
    escrever_resultado(req_id, "failed", f"Erro interno no syshelper: {exc}")
PYEOF
