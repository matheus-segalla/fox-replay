#!/usr/bin/env python3
"""
FOX REPLAY — Daemon Autônomo de Gravação Edge e Totem de Quadra (v3 Multi-Câmera)
Compatível com: Raspberry Pi 3B/3B+, 4 e 5 (Raspberry Pi OS Lite / 64-bit)

Arquitetura v3:
1. TotemSupervisor em processo único gerenciando 1 a 4+ canais isolados (CameraChannel) com retrocompatibilidade total para config.json v2.
2. Captura RTSP 100% remux (-c:v copy -c:a copy quando AAC ou -an) sem transcoding no Edge.
3. Buffer circular MPEG-TS e staging de recorte em RAM (/dev/shm/fox_buffer e /dev/shm/fox_work) com hardlinks zero-copy (os.link) e watchdog anti-OOM.
4. Controle de concorrência com REMUX_SEMAPHORE(2) + fila global serializada de upload (MAX_CONCURRENT_UPLOADS=1) + fila offline persistente por canal.
5. Pareamento Zero-Touch sequencial, heartbeats escalonados com host_id/canal_indice/gpio_pin e comandos NOC com escopo de canal ou host.
6. Microservidor HTTP local em 127.0.0.1:8080 alimentando Display Kiosk single-camera ou Multi-QR Split Grid.
"""

import os
import re
import sys
import time
import json
import math
import glob
import uuid
import queue
import base64
import socket
import hashlib
import random
import shutil
import ipaddress
import threading
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse
from collections import deque
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from datetime import datetime, timezone
from pathlib import Path
import requests

# Tentativa de carregar Serial para comunicação com Arduino
try:
    import serial
    import serial.tools.list_ports
    TEM_SERIAL = True
except ImportError:
    TEM_SERIAL = False
    print("Aviso: pyserial não encontrado. Instale com: pip3 install pyserial")

# Tentativa de carregar GPIO (contingência / bancada)
try:
    from gpiozero import Button
    TEM_GPIO = True
except ImportError:
    TEM_GPIO = False
    print("Aviso: gpiozero não encontrado. Modo sem GPIO direto ativado.")

# -------------------------------------------------------------
# CONFIGURAÇÕES DO SISTEMA EDGE
# -------------------------------------------------------------
TOTEM_VERSION = "3.2.1"
CONFIG_FILE = Path(os.environ.get("FOX_CONFIG_FILE", "/etc/foxreplay/config.json"))
APP_DIR = Path(os.environ.get("FOX_APP_DIR", "/opt/foxreplay"))
BUFFER_DIR = Path(os.environ.get("FOX_BUFFER_DIR", "/dev/shm/fox_buffer"))
STATUS_FILE = Path(os.environ.get("FOX_STATUS_FILE", "/dev/shm/totem_status.json"))
GRAVACOES_DIR = Path(os.environ.get("FOX_GRAVACOES_DIR", "/dev/shm/fox_work"))
FILA_OFFLINE_DIR = Path(os.environ.get("FOX_OFFLINE_DIR", "/var/lib/foxreplay/pendentes"))
SYSOPS_DIR = Path(os.environ.get("FOX_SYSOPS_DIR", "/var/lib/foxreplay/sysops"))
REBOOT_SENTINEL_FILE = Path(os.environ.get("FOX_REBOOT_SENTINEL", "/var/lib/foxreplay/.reboot-request"))
MODO_SIMULACAO = os.environ.get("FOX_MODO_SIMULACAO", "0") == "1"

PINO_BOTAO_GPIO = 17
DEFAULT_GPIO_PINS = (17, 27, 22, 23, 24, 25, 5, 6)
DEFAULT_ACCENT_COLORS = (
    "#f59e0b",
    "#10b981",
    "#3b82f6",
    "#a855f7",
    "#ef4444",
    "#06b6d4",
    "#84cc16",
    "#ec4899",
)
MAX_CHANNELS = 8
MAX_CONCURRENT_REMUX = 2
MAX_CONCURRENT_UPLOADS = 1
SHM_USAGE_THRESHOLD = 0.85
SHM_ORPHAN_MAX_AGE_SECONDS = 120
DISPLAY_REPLAY_TTL_MS = 90_000
DURACAO_REPLAY_SEGUNDOS = 30
# Regra do replay: termina POS_CLIQUE_SEGUNDOS depois do toque (t0) e cobre DURACAO_REPLAY_SEGUNDOS no total.
POS_CLIQUE_SEGUNDOS = float(os.environ.get("FOX_POS_CLIQUE_SEGUNDOS", "3"))
# Atraso da câmera entre a cena real e a chegada do quadro no Pi (codificação + rede).
# Ajustável por canal: FOX_LATENCIA_CAMERA_MS_CH1, FOX_LATENCIA_CAMERA_MS_CH2...
LATENCIA_CAMERA_PADRAO_MS = float(os.environ.get("FOX_LATENCIA_CAMERA_MS", "500"))
SEGMENTO_SEGUNDOS = 2
# Buffer circular de ~80s (40 x 2s): folga para o replay não ler um segmento sendo sobrescrito.
SEGMENTO_WRAP = 40
SEGMENTOS_LISTA_CSV = "segmentos.csv"
COOLDOWN_SEGUNDOS = 20
LIMITE_FILA_BYTES = 2 * 1024 * 1024 * 1024  # Teto global de 2GB para fila offline persistente
KIOSK_HTTP_HOST = "127.0.0.1"
KIOSK_HTTP_PORT = int(os.environ.get("FOX_KIOSK_PORT", "8080"))
HOST_SCOPED_ACTIONS = frozenset({
    "update_totem",
    "rollback_ota",
    "reboot",
    "restart_service",
    "reconnect_wifi",
    "recover_network",
    "sync_clock",
    "restart_kiosk",
})
FAST_POLL_INTERVAL_SECONDS = 2.5
DEFAULT_HEARTBEAT_SECONDS = 20.0
MAX_SNAPSHOT_B64_CHARS = 155_000
_REGEX_BOTAO_SERIAL = re.compile(r"FOX_BOTAO_PRESSIONADO(?::(\d+))?")

BASE_WEB_URL = os.environ.get("FOX_WEB_URL", "https://www.foxreplay.com.br").rstrip("/")

MIN_VIDEO_BYTES = 50_000
MAX_VIDEO_BYTES = 100 * 1024 * 1024
_REGEX_CREDENCIAIS_RTSP = re.compile(
    r"(rtsps?://)([^:@/\s]+):([^@/\s]+)@",
    re.IGNORECASE,
)
_REGEX_URL_SEGREDOS = re.compile(
    r"(X-Amz-Signature|X-Amz-Credential|token)=[^&\s\"']+",
    re.IGNORECASE,
)
_REGEX_TOKEN_TOTEM = re.compile(r"fox_tok_[0-9a-fA-F]+")
_BACKOFF_FILA_SEGUNDOS = (30, 60, 120, 300)


class ErroHttpUpload(RuntimeError):
    """Erro HTTP tipado durante upload/registro de replay na nuvem."""

    def __init__(self, status_code, mensagem, retry_after=None):
        self.status_code = int(status_code) if status_code is not None else None
        self.mensagem = sanitizar_segredos_log(mensagem)
        self.retry_after = retry_after
        super().__init__(f"{self.mensagem} ({self.status_code})")


def _extrair_retry_after(res):
    """Extrai o valor numérico do header Retry-After quando presente."""
    valor = res.headers.get("Retry-After") if res is not None else None
    if not valor:
        return None
    try:
        segundos = int(float(str(valor).strip()))
        return segundos if segundos > 0 else None
    except (ValueError, TypeError):
        return None


def sanitizar_segredos_log(texto):
    """Mascara credenciais RTSP, assinaturas de URL e tokens de totem em logs/telemetria."""
    if texto is None:
        return ""
    s = _REGEX_CREDENCIAIS_RTSP.sub(r"\1***:***@", str(texto))
    s = _REGEX_URL_SEGREDOS.sub(r"\1=***", s)
    s = _REGEX_TOKEN_TOTEM.sub("fox_tok_***", s)
    return s


def sanitizar_credenciais_rtsp(texto):
    """Mascara credenciais embutidas em URLs RTSP/RTSPS e segredos sensíveis."""
    return sanitizar_segredos_log(texto)


def _sanitizar_estrutura(valor):
    """Sanitiza recursivamente strings dentro de dicts, listas e tuplas."""
    if isinstance(valor, str):
        return sanitizar_segredos_log(valor)
    if isinstance(valor, dict):
        return {k: _sanitizar_estrutura(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [_sanitizar_estrutura(item) for item in valor]
    if isinstance(valor, tuple):
        return tuple(_sanitizar_estrutura(item) for item in valor)
    return valor


def sd_notify(mensagem):
    """Envia notificação systemd (READY=1 / WATCHDOG=1) em Python puro via NOTIFY_SOCKET."""
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr or not hasattr(socket, "AF_UNIX"):
        return False
    if addr.startswith("@"):
        addr = "\0" + addr[1:]
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sock:
            sock.sendto(mensagem.encode("utf-8"), addr)
        return True
    except Exception:
        return False


def _validar_ip_privado(host_str):
    """Valida que o alvo de ping é um IPv4 privado RFC1918 (bloqueia SSRF/abuso externo)."""
    try:
        ip = ipaddress.ip_address(str(host_str or "").strip())
        return ip.version == 4 and ip.is_private and not ip.is_loopback and not ip.is_multicast
    except ValueError:
        return False


def gerar_host_id():
    """Gera host_id determinístico ('foxpi-<12 hex>') sem expor machine-id ou serial bruto."""
    raw = ""
    try:
        machine_id_path = Path("/etc/machine-id")
        if machine_id_path.exists():
            raw = machine_id_path.read_text(encoding="utf-8", errors="ignore").strip()
    except Exception:
        raw = ""

    if not raw:
        try:
            cpuinfo_path = Path("/proc/cpuinfo")
            if cpuinfo_path.exists():
                for linha in cpuinfo_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if linha.lower().startswith("serial"):
                        partes = linha.split(":", 1)
                        if len(partes) == 2 and partes[1].strip():
                            raw = partes[1].strip()
                            break
        except Exception:
            raw = ""

    if not raw:
        raw = f"{uuid.getnode():012x}"

    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]
    return f"foxpi-{digest}"


def _validar_host_id(valor):
    if isinstance(valor, str):
        limpo = valor.strip()
        if re.match(r"^[a-zA-Z0-9_-]{4,64}$", limpo):
            return limpo
    return None


def _normalizar_canal_config(entry, default_index):
    """Normaliza uma entrada de canal do config.json (v2 promovido ou v3)."""
    dados = entry if isinstance(entry, dict) else {}
    try:
        canal_idx = int(dados.get("channel_index", default_index))
    except (TypeError, ValueError):
        canal_idx = default_index
    if canal_idx < 1 or canal_idx > MAX_CHANNELS:
        canal_idx = default_index

    gpio_padrao = DEFAULT_GPIO_PINS[(canal_idx - 1) % len(DEFAULT_GPIO_PINS)]
    try:
        gpio_pin = int(dados.get("gpio_pin", gpio_padrao))
    except (TypeError, ValueError):
        gpio_pin = gpio_padrao
    if gpio_pin < 2 or gpio_pin > 27:
        gpio_pin = gpio_padrao

    accent_padrao = DEFAULT_ACCENT_COLORS[(canal_idx - 1) % len(DEFAULT_ACCENT_COLORS)]
    accent_color = dados.get("accent_color")
    if not isinstance(accent_color, str) or not accent_color.strip():
        accent_color = accent_padrao

    nome_padrao = "Quadra Monitorada" if canal_idx == 1 else f"Quadra {canal_idx}"
    nome_quadra = dados.get("nome_quadra")
    if not isinstance(nome_quadra, str) or not nome_quadra.strip():
        nome_quadra = nome_padrao

    return {
        "channel_index": canal_idx,
        "gpio_pin": gpio_pin,
        "quadra_id": dados.get("quadra_id") or None,
        "arena_id": dados.get("arena_id") or None,
        "nome_quadra": nome_quadra.strip(),
        "token_autenticacao": dados.get("token_autenticacao") or None,
        "rtsp_url": dados.get("rtsp_url") or None,
        "accent_color": accent_color.strip(),
    }


def normalizar_config_v3(raw_config, host_id=None):
    """Carrega config v2 ou v3 de forma retrocompatível; promove v2 legado para Canal 1 (GPIO 17)."""
    bruto = raw_config if isinstance(raw_config, dict) else {}
    host_resolvido = _validar_host_id(bruto.get("host_id")) or _validar_host_id(host_id) or gerar_host_id()

    raw_channels = bruto.get("channels")
    if isinstance(raw_channels, list) and len(raw_channels) > 0:
        canais = []
        indices_usados = set()
        for pos, item in enumerate(raw_channels[:MAX_CHANNELS], start=1):
            canal = _normalizar_canal_config(item, pos)
            if canal["channel_index"] in indices_usados:
                for candidato in range(1, MAX_CHANNELS + 1):
                    if candidato not in indices_usados:
                        canal["channel_index"] = candidato
                        break
            indices_usados.add(canal["channel_index"])
            canais.append(canal)
        return (
            {
                "schema_version": 3,
                "host_id": host_resolvido,
                "channels": canais,
            },
            False,
        )

    canal_legado = _normalizar_canal_config(
        {
            "channel_index": 1,
            "gpio_pin": PINO_BOTAO_GPIO,
            "quadra_id": bruto.get("quadra_id"),
            "arena_id": bruto.get("arena_id"),
            "nome_quadra": bruto.get("nome_quadra") or "Quadra Monitorada",
            "token_autenticacao": bruto.get("token_autenticacao"),
            "rtsp_url": bruto.get("rtsp_url"),
            "accent_color": bruto.get("accent_color") or DEFAULT_ACCENT_COLORS[0],
        },
        1,
    )
    return (
        {
            "schema_version": 3,
            "host_id": host_resolvido,
            "channels": [canal_legado],
        },
        True,
    )


class CameraChannel:
    """Canal isolado de captura RTSP 100% remux em RAM e watchdog independente."""

    def __init__(
        self,
        channel_config,
        host_id,
        offline_root=None,
        on_trigger=None,
        on_status_change=None,
        is_running=None,
    ):
        cfg = _normalizar_canal_config(channel_config, 1)
        self.channel_index = cfg["channel_index"]
        self.gpio_pin = cfg["gpio_pin"]
        self.quadra_id = cfg["quadra_id"]
        self.arena_id = cfg["arena_id"]
        self.nome_quadra = cfg["nome_quadra"]
        self.token_autenticacao = cfg["token_autenticacao"]
        self.rtsp_url = cfg["rtsp_url"]
        self.accent_color = cfg["accent_color"]
        self.host_id = host_id

        self.buffer_dir = BUFFER_DIR / f"ch_{self.channel_index}"
        self.work_dir = GRAVACOES_DIR / f"ch_{self.channel_index}"
        self.offline_dir = (offline_root or FILA_OFFLINE_DIR) / f"ch_{self.channel_index}"
        self.lock_ffmpeg = threading.Lock()
        self.processo_ffmpeg_buffer = None
        self.ffmpeg_iniciado_em = 0.0
        self.camera_online = False
        self.audio_codec = None
        self._aviso_audio_nao_aac_enviado = False
        # A sonda de áudio abre uma conexão RTSP extra; algumas Intelbras derrubam a
        # gravação aberta logo em seguida. Por isso sondamos uma única vez por URL.
        self._audio_sondado = False
        self.ultimas_linhas_ffmpeg = deque(maxlen=6)

        self.lock_disparo = threading.Lock()
        self.ultimo_disparo_ts = 0.0
        self.lock_eventos = threading.Lock()
        self.fila_eventos = []
        self.limpar_erro_pendente = False
        self.arena_ativa = True
        self.iniciado = False
        self.lock_inicio = threading.Lock()
        self.botao_gpio = None
        self.pausado_offline_ate = 0.0

        self.estado = "pronto" if self.esta_vinculado() else "pareando"
        self.mensagem_status = (
            "Pronta para gravar" if self.esta_vinculado() else "Aguardando pareamento"
        )

        self._on_trigger = on_trigger
        self._on_status_change = on_status_change
        self._is_running = is_running or (lambda: True)

    def esta_vinculado(self):
        return bool(self.quadra_id and self.token_autenticacao)

    def acionar_botao_lance(self, t0=None):
        """t0 = instante do toque (time.time()), capturado o mais cedo possível pela origem do disparo."""
        if t0 is None:
            t0 = time.time()
        if callable(self._on_trigger):
            self._on_trigger(self, t0)

    def latencia_camera_segundos(self):
        """Atraso cena -> chegada no Pi deste canal (FOX_LATENCIA_CAMERA_MS_CH<n> ou padrão global)."""
        valor = os.environ.get(f"FOX_LATENCIA_CAMERA_MS_CH{self.channel_index}")
        try:
            ms = float(valor) if valor is not None else LATENCIA_CAMERA_PADRAO_MS
        except ValueError:
            ms = LATENCIA_CAMERA_PADRAO_MS
        return max(0.0, ms) / 1000.0

    def ler_lista_segmentos(self):
        """Segmentos FECHADOS segundo o ffmpeg: [(Path, inicio_s, fim_s)] na linha do tempo do vídeo."""
        lista_csv = self.buffer_dir / SEGMENTOS_LISTA_CSV
        segmentos = []
        try:
            with open(lista_csv, "r", encoding="utf-8") as f:
                for linha in f:
                    partes = linha.strip().split(",")
                    if len(partes) < 3:
                        continue
                    try:
                        inicio, fim = float(partes[1]), float(partes[2])
                    except ValueError:
                        continue  # linha em escrita
                    arq = self.buffer_dir / partes[0]
                    if fim > inicio and arq.exists():
                        segmentos.append((arq, inicio, fim))
        except FileNotFoundError:
            return []
        segmentos.sort(key=lambda s: s[1])
        return segmentos

    def definir_estado(self, estado, mensagem=None, notificar=True):
        self.estado = estado
        if mensagem is not None:
            self.mensagem_status = mensagem
        if notificar and callable(self._on_status_change):
            self._on_status_change(self, estado, self.mensagem_status)

    def to_config_dict(self):
        return {
            "channel_index": self.channel_index,
            "gpio_pin": self.gpio_pin,
            "quadra_id": self.quadra_id,
            "arena_id": self.arena_id,
            "nome_quadra": self.nome_quadra,
            "token_autenticacao": self.token_autenticacao,
            "rtsp_url": self.rtsp_url,
            "accent_color": self.accent_color,
        }

    def to_status_dict(self):
        return {
            "channel_index": self.channel_index,
            "nome_quadra": self.nome_quadra,
            "gpio_pin": self.gpio_pin,
            "accent_color": self.accent_color,
            "estado": self.estado,
            "camera_online": bool(self.camera_online or not self.rtsp_url),
            "mensagem": self.mensagem_status,
        }

    def registrar_evento(self, categoria, mensagem, nivel="error", detalhes=None):
        """Enfileira eventos de falha/aviso para envio ao NOC no próximo heartbeat deste canal."""
        evento = {
            "categoria": categoria,
            "nivel": nivel,
            "mensagem": sanitizar_segredos_log(mensagem)[:500],
            "detalhes": _sanitizar_estrutura(detalhes) if isinstance(detalhes, dict) else None,
            "criado_em": datetime.now(timezone.utc).isoformat(),
        }
        with self.lock_eventos:
            self.fila_eventos.append(evento)
            if len(self.fila_eventos) > 50:
                self.fila_eventos = self.fila_eventos[-50:]

    def _emitir_evento(self, categoria, mensagem, nivel="error", detalhes=None):
        self.registrar_evento(categoria, mensagem, nivel=nivel, detalhes=detalhes)

    def drenar_eventos(self, limite=15):
        with self.lock_eventos:
            return list(self.fila_eventos[:limite])

    def confirmar_eventos(self, qtd):
        if qtd <= 0:
            return
        with self.lock_eventos:
            self.fila_eventos = self.fila_eventos[qtd:]

    def _limpar_segmentos_antigos(self):
        # A lista CSV também sai: a linha do tempo recomeça do zero a cada novo ffmpeg.
        for arq in [*self.buffer_dir.glob("seg_*.ts"), self.buffer_dir / SEGMENTOS_LISTA_CSV]:
            try:
                arq.unlink()
            except Exception:
                pass

    def _consumir_stderr_ffmpeg(self, processo):
        """Drena o stderr do FFmpeg em tempo real para evitar deadlock de PIPE cheio (64KB)."""
        if not processo or not processo.stderr:
            return
        try:
            for linha_bytes in iter(processo.stderr.readline, b""):
                if not linha_bytes:
                    break
                linha = sanitizar_credenciais_rtsp(linha_bytes.decode("utf-8", errors="ignore").strip())
                if not linha:
                    continue
                if "Timestamps are unset" in linha:
                    continue
                self.ultimas_linhas_ffmpeg.append(linha[:240])
                print(f"🎬 [FFMPEG ch{self.channel_index}] {linha}")
        except Exception:
            pass
        finally:
            try:
                processo.stderr.close()
            except Exception:
                pass

    def detectar_codec_audio(self):
        """Sonda o codec de áudio do stream RTSP para operar 100% em remux (AAC ou -an).

        A sonda roda só uma vez por URL (não a cada reinício do FFmpeg) e pode ser
        dispensada com FOX_AUDIO_CH<n>=off|aac (ou FOX_AUDIO para todos os canais).
        """
        if not self.rtsp_url:
            self.audio_codec = None
            return None

        modo_fixo = (
            os.environ.get(f"FOX_AUDIO_CH{self.channel_index}")
            or os.environ.get("FOX_AUDIO")
            or ""
        ).strip().lower()
        if modo_fixo in ("off", "0", "false", "nao", "não", "sem"):
            self.audio_codec = None
            return None
        if modo_fixo == "aac":
            self.audio_codec = "aac"
            return "aac"

        if self._audio_sondado:
            return self.audio_codec

        try:
            probe = subprocess.run(
                [
                    "ffprobe",
                    "-v", "error",
                    "-rtsp_transport", "tcp",
                    "-select_streams", "a:0",
                    "-show_entries", "stream=codec_name",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    self.rtsp_url,
                ],
                capture_output=True,
                text=True,
                timeout=8,
            )
            if probe.returncode == 0:
                self._audio_sondado = True
                # Dá tempo da câmera liberar a sessão RTSP da sonda antes da gravação.
                time.sleep(float(os.environ.get("FOX_PAUSA_POS_SONDA_S", "3")))
                linhas = [ln.strip().lower() for ln in (probe.stdout or "").splitlines() if ln.strip()]
                codec = linhas[0] if linhas else ""
                if codec == "aac":
                    self.audio_codec = "aac"
                    return "aac"
                self.audio_codec = None
                if codec and not self._aviso_audio_nao_aac_enviado:
                    self._aviso_audio_nao_aac_enviado = True
                    msg = (
                        f"[Canal {self.channel_index}] Áudio '{codec}' não é AAC; "
                        "capturando sem áudio (-an) para evitar transcoding no Raspberry Pi. "
                        "Configure a câmera para AAC ou desative o áudio."
                    )
                    print(f"⚠️ {msg}")
                    self._emitir_evento(
                        "camera",
                        msg,
                        nivel="warn",
                        detalhes={"canal_indice": self.channel_index, "audio_codec": codec},
                    )
                return None
        except FileNotFoundError:
            print(f"⚠️ [ch{self.channel_index}] ffprobe não encontrado; operando com captura sem áudio (-an).")
        except Exception as err:
            print(
                f"⚠️ [ch{self.channel_index}] Falha ao sondar áudio RTSP ({sanitizar_segredos_log(err)}); "
                "operando sem áudio (-an)."
            )

        self.audio_codec = None
        return None

    def iniciar_buffer_camera(self):
        """Inicia captura contínua 100% remux em MPEG-TS (.ts) na RAM (/dev/shm/fox_buffer/ch_<n>)."""
        if not self.rtsp_url:
            print(f"⚠️ [ch{self.channel_index}] Nenhuma URL RTSP cadastrada. Operando sem captura RTSP.")
            return

        with self.lock_ffmpeg:
            if self.processo_ffmpeg_buffer and self.processo_ffmpeg_buffer.poll() is None:
                return

            self.buffer_dir.mkdir(parents=True, exist_ok=True)
            self._limpar_segmentos_antigos()
            self.detectar_codec_audio()

            cmd = [
                "ffmpeg", "-y", "-loglevel", "warning",
                "-fflags", "+nobuffer+genpts", "-flags", "low_delay",
                "-rtsp_transport", "tcp", "-timeout", "5000000",
                "-i", self.rtsp_url,
                "-c:v", "copy",
                *(["-c:a", "copy"] if self.audio_codec == "aac" else ["-an"]),
                "-f", "segment", "-segment_format", "mpegts",
                "-segment_format_options", "mpegts_flags=+initial_discontinuity",
                "-segment_time", str(SEGMENTO_SEGUNDOS), "-segment_wrap", str(SEGMENTO_WRAP),
                # Timestamps contínuos: os .ts emendados byte a byte mantêm a linha do tempo real.
                "-reset_timestamps", "0", "-flush_packets", "1",
                # Lista com início/fim de cada segmento fechado (base do corte exato pós-toque).
                "-segment_list", str(self.buffer_dir / SEGMENTOS_LISTA_CSV),
                "-segment_list_type", "csv", "-segment_list_size", str(SEGMENTO_WRAP),
                str(self.buffer_dir / "seg_%02d.ts"),
            ]

            modo_audio = "AAC copy" if self.audio_codec == "aac" else "sem áudio (-an)"
            print(f"🎥 [ch{self.channel_index}] Iniciando buffer circular MPEG-TS 100% remux ({modo_audio})...")
            self.processo_ffmpeg_buffer = subprocess.Popen(
                cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE
            )
            self.ffmpeg_iniciado_em = time.monotonic()
            threading.Thread(
                target=self._consumir_stderr_ffmpeg,
                args=(self.processo_ffmpeg_buffer,),
                daemon=True,
            ).start()

    def reiniciar_ffmpeg(self):
        """Encerra e reinicia exclusivamente o processo FFmpeg deste canal."""
        with self.lock_ffmpeg:
            if self.processo_ffmpeg_buffer:
                try:
                    self.processo_ffmpeg_buffer.terminate()
                    self.processo_ffmpeg_buffer.wait(timeout=4)
                except Exception:
                    try:
                        self.processo_ffmpeg_buffer.kill()
                    except Exception:
                        pass
                self.processo_ffmpeg_buffer = None
        self.iniciar_buffer_camera()

    def atualizar_rtsp_url(self, nova_url):
        self.rtsp_url = nova_url
        self._aviso_audio_nao_aac_enviado = False
        self._audio_sondado = False
        self.reiniciar_ffmpeg()

    def watchdog_buffer_camera(self):
        """Monitora apenas o FFmpeg e os segmentos .ts deste canal com backoff 3->6->12->24->30s."""
        backoff = 3
        camera_estava_offline = False

        while self._is_running():
            try:
                time.sleep(10)
                if not self.rtsp_url:
                    continue

                processo_caiu = (
                    self.processo_ffmpeg_buffer is None
                    or self.processo_ffmpeg_buffer.poll() is not None
                )

                stream_congelado = False
                motivo_congelamento = "stream RTSP congelado"
                segmentos = list(self.buffer_dir.glob("seg_*.ts"))
                if segmentos and not processo_caiu:
                    mais_recente = max(s.stat().st_mtime for s in segmentos)
                    if (time.time() - mais_recente) > 22:
                        stream_congelado = True
                elif not segmentos and not processo_caiu and self.ffmpeg_iniciado_em > 0:
                    if (time.monotonic() - self.ffmpeg_iniciado_em) > 30:
                        stream_congelado = True
                        motivo_congelamento = "handshake RTSP travado sem gerar segmentos"

                if processo_caiu or stream_congelado:
                    self.camera_online = False
                    if processo_caiu and self.processo_ffmpeg_buffer:
                        codigo_saida = self.processo_ffmpeg_buffer.returncode
                        motivo = f"processo encerrado (código {codigo_saida})"
                    elif processo_caiu:
                        motivo = "processo não iniciado"
                    else:
                        motivo = motivo_congelamento

                    stderr_recente = [sanitizar_credenciais_rtsp(l) for l in self.ultimas_linhas_ffmpeg]
                    print(
                        f"⚠️ [WATCHDOG ch{self.channel_index}] Falha na câmera ({motivo}). "
                        f"Reiniciando em {backoff}s..."
                    )
                    self._emitir_evento(
                        "camera",
                        f"[Canal {self.channel_index}] Falha na câmera: {motivo}",
                        nivel="error",
                        detalhes={"canal_indice": self.channel_index, "stderr": stderr_recente[-3:]}
                        if stderr_recente
                        else {"canal_indice": self.channel_index},
                    )
                    camera_estava_offline = True
                    self.definir_estado("camera_offline", "Reconectando câmera da quadra...")
                    time.sleep(backoff)
                    backoff = min(backoff * 2, 30)
                    self.reiniciar_ffmpeg()
                else:
                    backoff = 3
                    if segmentos:
                        self.camera_online = True
                    if camera_estava_offline and segmentos:
                        camera_estava_offline = False
                        self.limpar_erro_pendente = True
                        print(f"✅ [WATCHDOG ch{self.channel_index}] Câmera RTSP restabelecida!")
                        self._emitir_evento(
                            "camera",
                            f"[Canal {self.channel_index}] Câmera RTSP restabelecida com sucesso.",
                            nivel="info",
                            detalhes={"canal_indice": self.channel_index},
                        )
                        self.definir_estado("pronto", "Câmera conectada e pronta para gravar!")
            except Exception as err:
                print(f"⚠️ [WATCHDOG ch{self.channel_index}] Erro inesperado no watchdog: {err}")
                self._emitir_evento("sistema", f"[Canal {self.channel_index}] Erro no watchdog da câmera: {err}")
                time.sleep(5)


class KioskHTTPHandler(BaseHTTPRequestHandler):
    """Serve exclusivamente display.html, qrcode.min.js local e status.json em localhost."""

    def log_message(self, format, *args):
        # Evita poluir o journald com polling de 2s do display
        return

    def _enviar(self, status_code, content_type, data_bytes):
        self.send_response(status_code)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Content-Length", str(len(data_bytes)))
        self.end_headers()
        self.wfile.write(data_bytes)

    def do_GET(self):
        rota = self.path.split("?", 1)[0]

        if rota in ("/", "/display.html"):
            arquivo = APP_DIR / "display.html"
            if not arquivo.exists():
                arquivo = Path(__file__).resolve().parent / "display.html"
            if arquivo.exists():
                self._enviar(200, "text/html; charset=utf-8", arquivo.read_bytes())
            else:
                self._enviar(404, "text/plain; charset=utf-8", b"display.html nao encontrado")
            return

        if rota == "/qrcode.min.js":
            arquivo = APP_DIR / "qrcode.min.js"
            if arquivo.exists():
                self._enviar(200, "application/javascript; charset=utf-8", arquivo.read_bytes())
            else:
                self._enviar(404, "text/plain; charset=utf-8", b"qrcode.min.js nao encontrado")
            return

        if rota == "/status.json":
            if STATUS_FILE.exists():
                try:
                    self._enviar(200, "application/json; charset=utf-8", STATUS_FILE.read_bytes())
                    return
                except Exception:
                    pass
            self._enviar(200, "application/json; charset=utf-8", b'{"modo":"inicializando"}')
            return

        self._enviar(404, "text/plain; charset=utf-8", b"Not Found")


class TotemSupervisor:
    """Supervisor em processo único gerenciando 1 a N instâncias isoladas de CameraChannel."""

    def __init__(self):
        self.http = requests.Session()
        raw_config = self.carregar_config()
        self.config, self.is_legacy_v2 = normalizar_config_v3(raw_config)
        self.host_id = self.config["host_id"]

        self.executando = True
        self.lock_config = threading.Lock()
        self.lock_display = threading.Lock()
        self.lock_comando_host = threading.Lock()
        self.lock_telemetria = threading.Lock()
        self.lock_syshelper = threading.Lock()
        self.comandos_host_executados = set()
        self.remux_semaphore = threading.Semaphore(MAX_CONCURRENT_REMUX)
        self.lock_upload_http = threading.Lock()
        self.upload_queue = queue.Queue()
        self.evento_rede_restaurada = threading.Event()
        self.arduino_conectado = False
        self.fast_poll_ate = 0.0
        self._cache_telemetria = (0.0, {})

        self.replays_recentes = []
        self.pareamento_ativo = None
        self.daemon_sha256 = self._calcular_sha256_arquivo(Path(__file__).resolve())

        BUFFER_DIR.mkdir(parents=True, exist_ok=True)
        GRAVACOES_DIR.mkdir(parents=True, exist_ok=True)
        self.fila_offline_dir = FILA_OFFLINE_DIR
        try:
            self.fila_offline_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            self.fila_offline_dir = GRAVACOES_DIR / "pendentes"
            self.fila_offline_dir.mkdir(parents=True, exist_ok=True)

        canais_ordenados = sorted(
            self.config["channels"], key=lambda item: item.get("channel_index", 1)
        )
        self.channels = [
            CameraChannel(
                ch_cfg,
                host_id=self.host_id,
                offline_root=self.fila_offline_dir,
                on_trigger=self.acionar_botao_lance,
                on_status_change=self._ao_mudar_estado_canal,
                is_running=lambda: self.executando,
            )
            for ch_cfg in canais_ordenados
        ]
        self.canal_principal = self.channels[0]
        self.multi_camera = len(self.channels) > 1

        for ch in self.channels:
            ch.buffer_dir.mkdir(parents=True, exist_ok=True)
            ch.work_dir.mkdir(parents=True, exist_ok=True)
            try:
                ch.offline_dir.mkdir(parents=True, exist_ok=True)
            except Exception:
                ch.offline_dir = self.fila_offline_dir / f"ch_{ch.channel_index}"
                ch.offline_dir.mkdir(parents=True, exist_ok=True)

    @property
    def quadra_id(self):
        return self.canal_principal.quadra_id

    @property
    def arena_id(self):
        for ch in self.channels:
            if ch.arena_id:
                return ch.arena_id
        return None

    @property
    def nome_quadra(self):
        return self.canal_principal.nome_quadra

    @property
    def token_autenticacao(self):
        return self.canal_principal.token_autenticacao

    @property
    def rtsp_url(self):
        return self.canal_principal.rtsp_url

    @property
    def camera_online(self):
        return self.canal_principal.camera_online

    @camera_online.setter
    def camera_online(self, valor):
        self.canal_principal.camera_online = bool(valor)

    def obter_canal(self, channel_index):
        for ch in self.channels:
            if ch.channel_index == channel_index:
                return ch
        return None

    # ---------------------------------------------------------
    # CONFIGURAÇÃO SEGURA (chmod 0600 + fsync + backup .bak anti-queda de energia)
    # ---------------------------------------------------------
    def carregar_config(self):
        backup_path = CONFIG_FILE.with_name(f"{CONFIG_FILE.name}.bak")
        for caminho, eh_backup in ((CONFIG_FILE, False), (backup_path, True)):
            if not caminho.exists():
                continue
            try:
                conteudo = caminho.read_text(encoding="utf-8")
                if not conteudo.strip():
                    raise ValueError("Arquivo vazio")
                dados = json.loads(conteudo)
                if not isinstance(dados, dict):
                    raise ValueError("JSON raiz inválido")
                if eh_backup:
                    print(f"🛡️ [CONFIG] Restaurando {CONFIG_FILE} a partir de {backup_path} após falha de energia!")
                    try:
                        shutil.copy2(backup_path, CONFIG_FILE)
                        os.chmod(CONFIG_FILE, 0o600)
                    except Exception:
                        pass
                return dados
            except Exception as e:
                print(f"⚠️ Erro ao ler {caminho}: {e}")
        return {}

    def _fsync_dir(self, dir_path):
        try:
            dir_fd = os.open(str(dir_path), os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except Exception:
            pass

    def salvar_config(self, dados=None, channel=None):
        with self.lock_config:
            CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
            if isinstance(dados, dict):
                if "channels" in dados:
                    self.config, self.is_legacy_v2 = normalizar_config_v3(dados, host_id=self.host_id)
                else:
                    alvo = channel or self.canal_principal
                    for campo in (
                        "quadra_id",
                        "arena_id",
                        "nome_quadra",
                        "token_autenticacao",
                        "rtsp_url",
                        "accent_color",
                        "gpio_pin",
                    ):
                        if campo in dados:
                            setattr(alvo, campo, dados[campo])

            payload_salvar = {
                "schema_version": 3,
                "host_id": self.host_id,
                "channels": [ch.to_config_dict() for ch in self.channels],
            }
            if self.is_legacy_v2 and len(self.channels) == 1:
                # Preserva chaves de topo v2 para retrocompatibilidade em campo
                ch1 = self.channels[0]
                if ch1.quadra_id:
                    payload_salvar["quadra_id"] = ch1.quadra_id
                if ch1.arena_id:
                    payload_salvar["arena_id"] = ch1.arena_id
                if ch1.nome_quadra:
                    payload_salvar["nome_quadra"] = ch1.nome_quadra
                if ch1.token_autenticacao:
                    payload_salvar["token_autenticacao"] = ch1.token_autenticacao
                if ch1.rtsp_url:
                    payload_salvar["rtsp_url"] = ch1.rtsp_url

            self.config = payload_salvar
            json_texto = json.dumps(self.config, indent=4)

            # Backup íntegro anterior antes de sobrescrever
            backup_path = CONFIG_FILE.with_name(f"{CONFIG_FILE.name}.bak")
            if CONFIG_FILE.exists():
                try:
                    if CONFIG_FILE.stat().st_size > 20:
                        shutil.copy2(CONFIG_FILE, backup_path)
                        os.chmod(backup_path, 0o600)
                except Exception:
                    pass

            tmp_path = CONFIG_FILE.with_suffix(".tmp")
            fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(json_texto)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_path, CONFIG_FILE)
            self._fsync_dir(CONFIG_FILE.parent)
            try:
                os.chmod(CONFIG_FILE, 0o600)
            except Exception:
                pass
            print("Configuração salva com segurança (fsync + backup) em", CONFIG_FILE)

    # ---------------------------------------------------------
    # DISPLAY KIOSK (ESCRITA ATÔMICA + CONTRATO SINGLE & MULTI)
    # ---------------------------------------------------------
    def _escrever_status_atomico(self, payload):
        STATUS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp_status = STATUS_FILE.with_suffix(".tmp")
        try:
            with open(tmp_status, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False)
            os.replace(tmp_status, STATUS_FILE)
        except Exception as e:
            print(f"Erro ao atualizar status do display: {e}")

    def atualizar_display_kiosk(self, dados):
        """Grava estado de forma atômica (modo legado single-camera preservado)."""
        if self.multi_camera:
            self.publicar_status_multi()
            return
        with self.lock_display:
            payload = dict(dados)
            payload["multi_camera"] = False
            payload["atualizado_em"] = int(time.time() * 1000)
            payload.setdefault("nome_quadra", self.nome_quadra)
            if self.arena_id:
                payload.setdefault("url_arena", f"{BASE_WEB_URL}/arena/{self.arena_id}")
            self._escrever_status_atomico(payload)

    def publicar_status_multi(self):
        """Publica contrato multi-quadra em /dev/shm/totem_status.json sem atropelamento."""
        with self.lock_display:
            agora_ms = int(time.time() * 1000)
            self.replays_recentes = [
                r for r in self.replays_recentes if r.get("expira_display_em_ms", 0) > agora_ms
            ]
            replays_ativos = list(self.replays_recentes)

            if replays_ativos:
                modo = "multi_replay"
            elif self.pareamento_ativo:
                modo = "pareamento"
            elif any(ch.estado in ("gravando", "enviando") for ch in self.channels):
                modo = "gravando"
            elif all(ch.estado == "camera_offline" for ch in self.channels if ch.esta_vinculado()) and any(
                ch.esta_vinculado() for ch in self.channels
            ):
                modo = "camera_offline"
            else:
                modo = "pronto"

            payload = {
                "multi_camera": True,
                "modo": modo,
                "nome_quadra": f"Arena Fox ({len(self.channels)} Quadras)",
                "url_arena": f"{BASE_WEB_URL}/arena/{self.arena_id}" if self.arena_id else None,
                "pareamento_ativo": dict(self.pareamento_ativo) if self.pareamento_ativo else None,
                "canais": [ch.to_status_dict() for ch in self.channels],
                "replays_recentes": replays_ativos,
                "atualizado_em": agora_ms,
            }
            self._escrever_status_atomico(payload)

    def _ao_mudar_estado_canal(self, channel, estado, mensagem):
        if self.multi_camera:
            self.publicar_status_multi()
            return
        modo_legado = "gravando" if estado == "enviando" else estado
        self.atualizar_display_kiosk({
            "modo": modo_legado,
            "mensagem": mensagem,
            "nome_quadra": channel.nome_quadra,
        })

    def registrar_replay_pronto(self, channel, id_replay, url_jogada):
        """Publica replay pronto no display (Hero single-camera ou Multi-QR Split Grid)."""
        if not self.multi_camera:
            self.atualizar_display_kiosk({
                "modo": "replay_pronto",
                "url_jogada": url_jogada,
                "id_replay": id_replay,
                "nome_quadra": channel.nome_quadra,
            })
            return

        with self.lock_display:
            agora_ms = int(time.time() * 1000)
            self.replays_recentes = [
                r
                for r in self.replays_recentes
                if r.get("expira_display_em_ms", 0) > agora_ms
                and r.get("channel_index") != channel.channel_index
            ]
            self.replays_recentes.append({
                "channel_index": channel.channel_index,
                "nome_quadra": channel.nome_quadra,
                "accent_color": channel.accent_color,
                "id_replay": id_replay,
                "url_jogada": url_jogada,
                "criado_em_ms": agora_ms,
                "expira_display_em_ms": agora_ms + DISPLAY_REPLAY_TTL_MS,
            })
        self.publicar_status_multi()

    def iniciar_servidor_kiosk(self):
        try:
            servidor = ThreadingHTTPServer((KIOSK_HTTP_HOST, KIOSK_HTTP_PORT), KioskHTTPHandler)
            t = threading.Thread(target=servidor.serve_forever, daemon=True)
            t.start()
            print(f"🖥️ Display Kiosk HTTP ativo em http://{KIOSK_HTTP_HOST}:{KIOSK_HTTP_PORT}/")
        except Exception as e:
            print(f"⚠️ Não foi possível iniciar microservidor Kiosk ({e})")

    # ---------------------------------------------------------
    # PAREAMENTO ZERO-TOUCH SEQUENCIAL (/api/totem/pair)
    # ---------------------------------------------------------
    def _parear_canal(self, channel):
        """Solicita código + pair_secret e aguarda vinculação de um único canal por vez."""
        codigo = None
        pair_secret = None
        total_canais = len(self.channels)

        while self.executando and not channel.esta_vinculado():
            if not codigo or not pair_secret:
                try:
                    res = self.http.post(f"{BASE_WEB_URL}/api/totem/pair", timeout=(5, 15))
                    if res.status_code in (200, 201):
                        dados = res.json()
                        codigo = dados["codigo"]
                        pair_secret = dados["pair_secret"]
                        url_ativacao = f"{BASE_WEB_URL}/ativar?codigo={codigo}"
                        print(
                            f"=== CANAL {channel.channel_index}/{total_canais} (GPIO {channel.gpio_pin}) "
                            f"AGUARDANDO ATIVAÇÃO ==="
                        )
                        print(f"Código na tela: {codigo}")
                        channel.definir_estado("pareando", "Aguardando ativação no painel", notificar=False)
                        if self.multi_camera:
                            with self.lock_display:
                                self.pareamento_ativo = {
                                    "channel_index": channel.channel_index,
                                    "total_canais": total_canais,
                                    "gpio_pin": channel.gpio_pin,
                                    "codigo": codigo,
                                    "url_ativacao": url_ativacao,
                                }
                            self.publicar_status_multi()
                        else:
                            self.atualizar_display_kiosk({
                                "modo": "pareamento",
                                "codigo": codigo,
                                "url_ativacao": url_ativacao,
                            })
                    else:
                        print(
                            f"Erro ao iniciar pareamento (ch{channel.channel_index}):",
                            res.status_code,
                            sanitizar_segredos_log(res.text[:160]),
                        )
                        time.sleep(5)
                        continue
                except Exception as e:
                    print(
                        f"Sem conexão para iniciar pareamento ch{channel.channel_index} (5s):",
                        sanitizar_segredos_log(e),
                    )
                    time.sleep(5)
                    continue

            try:
                res = self.http.get(
                    f"{BASE_WEB_URL}/api/totem/pair",
                    params={"codigo": codigo},
                    headers={"X-Pair-Secret": pair_secret},
                    timeout=(5, 10),
                )

                if res.status_code == 410:
                    print(f"⏱️ [ch{channel.channel_index}] Código expirado. Gerando novo código...")
                    codigo = None
                    pair_secret = None
                    continue

                if res.status_code == 200:
                    dados = res.json()
                    if dados.get("status") == "vinculado":
                        nova_config = {
                            "quadra_id": dados.get("quadra_id"),
                            "arena_id": dados.get("arena_id"),
                            "token_autenticacao": dados.get("token_gerado"),
                            "nome_quadra": dados.get("nome_quadra") or f"Quadra {channel.channel_index}",
                        }
                        if dados.get("camera_url"):
                            nova_config["rtsp_url"] = dados["camera_url"]

                        self.salvar_config(nova_config, channel=channel)
                        print(
                            f"✅ [ch{channel.channel_index}] Vinculado à {channel.nome_quadra} ({channel.quadra_id})"
                        )
                        if self.multi_camera:
                            with self.lock_display:
                                self.pareamento_ativo = None
                        channel.definir_estado("pronto", "Totem ativado e pronto para gravar!")
                        self._iniciar_operacao_canal(channel)
                        return
            except Exception as e:
                print(f"Aguardando ativação (ch{channel.channel_index}):", sanitizar_segredos_log(e))
            time.sleep(3)

    def _loop_pareamento_sequencial(self):
        """Pareia canais pendentes um por vez para respeitar rate limit por IP de /api/totem/pair."""
        for ch in self.channels:
            if not self.executando:
                break
            if not ch.esta_vinculado():
                self._parear_canal(ch)

    # ---------------------------------------------------------
    # OPERAÇÃO ISOLADA POR CANAL (BUFFER + WATCHDOG + HEARTBEAT)
    # ---------------------------------------------------------
    def _iniciar_operacao_canal(self, channel):
        """Inicia captura RTSP 100% remux, watchdog e heartbeat escalonado de um canal."""
        with channel.lock_inicio:
            if channel.iniciado:
                return
            channel.iniciado = True

        channel.definir_estado("pronto", "Pronta para gravar", notificar=False)
        channel.iniciar_buffer_camera()
        threading.Thread(target=channel.watchdog_buffer_camera, daemon=True).start()
        threading.Thread(target=self._loop_heartbeat_canal, args=(channel,), daemon=True).start()

    def iniciar_buffer_camera(self):
        for ch in self.channels:
            if ch.esta_vinculado():
                ch.iniciar_buffer_camera()

    def _reiniciar_ffmpeg(self, channel=None):
        (channel or self.canal_principal).reiniciar_ffmpeg()

    def registrar_evento(self, categoria, mensagem, nivel="error", detalhes=None, channel=None):
        """Enfileira eventos de falha/aviso para envio ao NOC Admin no próximo heartbeat."""
        alvo = channel or self.canal_principal
        alvo.registrar_evento(categoria, mensagem, nivel=nivel, detalhes=detalhes)

    def watchdog_buffer_camera(self):
        """Monitora o processo FFmpeg e segmentos .ts do canal principal."""
        self.canal_principal.watchdog_buffer_camera()

    def _contar_fila_offline_canal(self, channel):
        total = 0
        try:
            if channel.offline_dir.exists():
                total += len(list(channel.offline_dir.glob("*.mp4")))
            if channel.channel_index == 1 and self.fila_offline_dir.exists():
                total += len(list(self.fila_offline_dir.glob("*.mp4")))
        except Exception:
            pass
        return total

    def _obter_uso_shm(self):
        """Retorna (ratio, usado_mb, total_mb) do /dev/shm (fallback para GRAVACOES_DIR)."""
        alvo = Path("/dev/shm") if Path("/dev/shm").exists() else GRAVACOES_DIR
        try:
            uso = shutil.disk_usage(alvo)
            ratio = (uso.used / uso.total) if uso.total > 0 else 0.0
            return ratio, uso.used / (1024 * 1024), uso.total / (1024 * 1024)
        except Exception:
            return 0.0, 0.0, 0.0

    def _resumo_canais_e_shm(self):
        """Monta resumo textual de todos os canais e do uso de /dev/shm para comandos NOC."""
        ratio, usado_mb, total_mb = self._obter_uso_shm()
        linhas = [
            f"=== /dev/shm (RAM) ===\n{usado_mb:.1f} MB / {total_mb:.1f} MB ({ratio * 100:.1f}%) | upload_queue={self.upload_queue.qsize()}"
        ]
        detalhes_canais = []
        for ch in self.channels:
            fila_qtd = self._contar_fila_offline_canal(ch)
            cam_ok = bool(ch.camera_online or not ch.rtsp_url)
            audio = ch.audio_codec or "none(-an)"
            detalhes_canais.append(
                f"Canal {ch.channel_index} ({ch.nome_quadra}) | GPIO {ch.gpio_pin} | "
                f"vinculado={ch.esta_vinculado()} | estado={ch.estado} | "
                f"camera_online={cam_ok} | audio={audio} | fila_offline={fila_qtd}"
            )
        linhas.append("=== Canais ===\n" + "\n".join(detalhes_canais))
        return "\n\n".join(linhas)

    def _syshelper_ativo(self):
        try:
            chk = subprocess.run(
                ["systemctl", "is-active", "foxreplay-syshelper.path"],
                capture_output=True,
                text=True,
                timeout=4,
            )
            return chk.returncode == 0 and chk.stdout.strip() == "active"
        except Exception:
            return False

    def _invocar_syshelper(self, action, payload=None, timeout=25):
        """Envia ação privilegiada da allowlist ao foxreplay-syshelper.path sem quebrar NoNewPrivileges."""
        with self.lock_syshelper:
            req_id = uuid.uuid4().hex[:16]
            req_file = SYSOPS_DIR / "request.json"
            res_file = SYSOPS_DIR / "result.json"
            try:
                SYSOPS_DIR.mkdir(parents=True, exist_ok=True)
                res_file.unlink(missing_ok=True)
                tmp = SYSOPS_DIR / f".req_{req_id}.tmp"
                tmp.write_text(
                    json.dumps(
                        {"id": req_id, "action": action, "payload": payload or {}},
                        ensure_ascii=False,
                    ),
                    encoding="utf-8",
                )
                os.replace(tmp, req_file)
            except Exception as err:
                return None, f"Falha ao acionar foxreplay-syshelper: {err}"

            prazo = time.monotonic() + timeout
            while time.monotonic() < prazo:
                if res_file.exists():
                    try:
                        dados = json.loads(res_file.read_text(encoding="utf-8"))
                        if dados.get("id") == req_id:
                            return dados, None
                    except Exception:
                        pass
                time.sleep(0.35)
            return None, "Timeout aguardando foxreplay-syshelper (verifique se foxreplay-syshelper.path está instalado)."

    def _coletar_telemetria_host(self):
        """Coleta telemetria leve de saúde do Pi (rede cabeada, temperatura, energia, disco, RAM, uptime)."""
        agora = time.monotonic()
        with self.lock_telemetria:
            ts_cache, dados_cache = self._cache_telemetria
            if dados_cache and (agora - ts_cache) < 15.0:
                return dict(dados_cache)

        telemetria = {
            "arduino_connected": bool(self.arduino_conectado),
            "syshelper_ready": False,
        }

        # Temperatura CPU
        try:
            temp_raw = Path("/sys/class/thermal/thermal_zone0/temp").read_text().strip()
            telemetria["cpu_temp_c"] = round(int(temp_raw) / 1000.0, 1)
        except Exception:
            pass

        # Uptime em segundos
        try:
            up_raw = Path("/proc/uptime").read_text().split()[0]
            telemetria["uptime_sec"] = int(float(up_raw))
        except Exception:
            pass

        # RAM % via /proc/meminfo
        try:
            mem = {}
            for ln in Path("/proc/meminfo").read_text(encoding="utf-8", errors="ignore").splitlines():
                partes = ln.split(":")
                if len(partes) == 2:
                    mem[partes[0].strip()] = int(partes[1].strip().split()[0])
            total_kb = mem.get("MemTotal", 0)
            avail_kb = mem.get("MemAvailable", mem.get("MemFree", 0))
            if total_kb > 0:
                telemetria["ram_used_pct"] = round(((total_kb - avail_kb) / total_kb) * 100.0, 1)
        except Exception:
            pass

        # Uso de /dev/shm e disco /
        try:
            ratio_shm, _, _ = self._obter_uso_shm()
            telemetria["shm_used_pct"] = round(ratio_shm * 100.0, 1)
        except Exception:
            pass
        try:
            uso_root = shutil.disk_usage("/")
            if uso_root.total > 0:
                telemetria["disk_used_pct"] = round((uso_root.used / uso_root.total) * 100.0, 1)
        except Exception:
            pass

        # Subtensão / Throttling (Raspberry Pi firmware)
        try:
            thr_hex = None
            thr_sys = Path("/sys/devices/platform/soc/soc:firmware/get_throttled")
            if thr_sys.exists():
                thr_hex = thr_sys.read_text().strip()
            else:
                r_vc = subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, text=True, timeout=3)
                if r_vc.returncode == 0 and "=" in (r_vc.stdout or ""):
                    thr_hex = r_vc.stdout.strip().split("=", 1)[1].strip()
            if thr_hex:
                val = int(thr_hex, 16)
                telemetria["throttled_hex"] = hex(val)
                telemetria["undervoltage_now"] = bool(val & 0x1)
                telemetria["undervoltage_past"] = bool(val & 0x10000)
        except Exception:
            pass

        # Interface de rede cabeada principal, link carrier, velocidade Mbps, IP local e gateway
        try:
            net_iface = None
            gateway_ip = None
            r_rt = subprocess.run(["ip", "route", "show", "default"], capture_output=True, text=True, timeout=3)
            if r_rt.returncode == 0 and r_rt.stdout.strip():
                tokens = r_rt.stdout.strip().splitlines()[0].split()
                for idx, tok in enumerate(tokens):
                    if tok == "via" and idx + 1 < len(tokens):
                        gateway_ip = tokens[idx + 1]
                    elif tok == "dev" and idx + 1 < len(tokens):
                        net_iface = tokens[idx + 1]
            if not net_iface:
                for cand in sorted(Path("/sys/class/net").glob("*")):
                    if cand.name.startswith(("eth", "en")):
                        net_iface = cand.name
                        break
            if net_iface:
                telemetria["net_iface"] = net_iface
                if gateway_ip:
                    telemetria["gateway_ip"] = gateway_ip
                carrier_path = Path(f"/sys/class/net/{net_iface}/carrier")
                if carrier_path.exists():
                    telemetria["eth_carrier"] = carrier_path.read_text().strip() == "1"
                speed_path = Path(f"/sys/class/net/{net_iface}/speed")
                if speed_path.exists():
                    try:
                        spd = int(speed_path.read_text().strip())
                        if spd > 0:
                            telemetria["eth_speed_mbps"] = spd
                    except Exception:
                        pass
                r_ip = subprocess.run(["ip", "-4", "-o", "addr", "show", "dev", net_iface], capture_output=True, text=True, timeout=3)
                if r_ip.returncode == 0 and r_ip.stdout.strip():
                    m_ip = re.search(r"inet\s+(\d+\.\d+\.\d+\.\d+)", r_ip.stdout)
                    if m_ip:
                        telemetria["ip_local"] = m_ip.group(1)
        except Exception:
            pass

        # Relógio NTP sincronizado
        try:
            r_td = subprocess.run(
                ["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                capture_output=True,
                text=True,
                timeout=3,
            )
            if r_td.returncode == 0:
                telemetria["clock_synced"] = r_td.stdout.strip().lower() == "yes"
        except Exception:
            pass

        telemetria["syshelper_ready"] = self._syshelper_ativo()

        with self.lock_telemetria:
            self._cache_telemetria = (agora, dict(telemetria))
        return telemetria

    def _tentar_recuperar_rede(self):
        """Tenta recuperar a conexão cabeada (ou Wi-Fi legado) via syshelper ou fallback local."""
        if self._syshelper_ativo():
            res, err = self._invocar_syshelper("recover_network", timeout=20)
            if res and res.get("status") == "completed":
                print("🌐 [REDE] Recuperação de rede executada via foxreplay-syshelper.")
                return res.get("output") or "Rede renovada via syshelper."
            if err:
                print(f"⚠️ [REDE] Syshelper falhou ({err}); usando fallback local.")
        try:
            subprocess.run(["nmcli", "device", "connect", "eth0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=12)
            subprocess.run(["nmcli", "device", "connect", "wlan0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=12)
            print("🌐 [REDE] Tentativa local de reconexão executada.")
        except Exception:
            pass
        return None

    def _loop_heartbeat_canal(self, channel):
        """Reporta saúde deste canal ao NOC com offset escalonado, telemetria e Fast-Poll dinâmico."""
        offset_inicial = max(0, (channel.channel_index - 1) * 5)
        if offset_inicial > 0:
            time.sleep(offset_inicial)

        falhas_rede_consecutivas = 0
        while self.executando:
            try:
                if channel.token_autenticacao:
                    fila_qtd = self._contar_fila_offline_canal(channel)
                    lote_eventos = channel.drenar_eventos(15)

                    payload = {
                        "camera_online": bool(channel.camera_online or not channel.rtsp_url),
                        "fila_offline_qtd": fila_qtd,
                        "daemon_version": TOTEM_VERSION,
                        "host_id": self.host_id,
                        "canal_indice": channel.channel_index,
                        "gpio_pin": channel.gpio_pin,
                        "telemetry": self._coletar_telemetria_host(),
                    }
                    if self.daemon_sha256:
                        payload["daemon_sha256"] = self.daemon_sha256
                    if lote_eventos:
                        payload["eventos"] = lote_eventos
                    if channel.limpar_erro_pendente:
                        payload["limpar_erro"] = True

                    try:
                        res = self.http.post(
                            f"{BASE_WEB_URL}/api/totem/heartbeat",
                            headers={
                                "Authorization": f"Bearer {channel.token_autenticacao}",
                                "Content-Type": "application/json",
                            },
                            json=payload,
                            timeout=(5, 10),
                        )
                        if res.status_code == 200:
                            if falhas_rede_consecutivas > 0:
                                print(f"🌐 [HEARTBEAT ch{channel.channel_index}] Conectividade restaurada! Acordando fila offline...")
                                self.evento_rede_restaurada.set()
                            falhas_rede_consecutivas = 0
                            channel.confirmar_eventos(len(lote_eventos))
                            channel.limpar_erro_pendente = False

                            dados = res.json()
                            nova_ativa = dados.get("arena_ativa", True)
                            nova_camera = dados.get("camera_url")

                            # Fast-Poll dinâmico quando operador abre Terminal no NOC
                            fast_poll_until = dados.get("fast_poll_until")
                            if isinstance(fast_poll_until, str) and fast_poll_until.strip():
                                try:
                                    dt_fp = datetime.fromisoformat(fast_poll_until.replace("Z", "+00:00"))
                                    restante = (dt_fp - datetime.now(timezone.utc)).total_seconds()
                                    if restante > 0:
                                        self.fast_poll_ate = max(
                                            self.fast_poll_ate,
                                            time.monotonic() + min(restante, 180.0),
                                        )
                                except Exception:
                                    pass

                            if nova_camera and nova_camera != channel.rtsp_url:
                                print(
                                    f"🔄 [HEARTBEAT ch{channel.channel_index}] Nova URL RTSP recebida do NOC. Aplicando..."
                                )
                                self.salvar_config({"rtsp_url": nova_camera}, channel=channel)
                                channel.atualizar_rtsp_url(nova_camera)

                            if nova_ativa != channel.arena_ativa:
                                channel.arena_ativa = nova_ativa
                                if not nova_ativa:
                                    channel.definir_estado("pronto", "Serviço temporariamente em manutenção.")
                                else:
                                    channel.definir_estado("pronto", "Totem operacional e pronto para gravar!")

                            cmd_pendente = dados.get("pending_command")
                            if isinstance(cmd_pendente, dict) and cmd_pendente.get("id") and cmd_pendente.get("action"):
                                self.fast_poll_ate = max(self.fast_poll_ate, time.monotonic() + 90.0)
                                cmd_payload = cmd_pendente.get("payload")
                                if not isinstance(cmd_payload, dict):
                                    cmd_payload = {}
                                threading.Thread(
                                    target=self._executar_comando_remoto,
                                    args=(channel, cmd_pendente["id"], cmd_pendente["action"], cmd_payload),
                                    daemon=True,
                                ).start()
                        else:
                            corpo_sanitizado = sanitizar_segredos_log(res.text[:160])
                            msg_http = (
                                f"[Canal {channel.channel_index}] Heartbeat rejeitado pelo NOC "
                                f"(HTTP {res.status_code}): {corpo_sanitizado}"
                            )
                            print(f"⚠️ [HEARTBEAT ch{channel.channel_index}] {msg_http}")
                            channel.registrar_evento("heartbeat", msg_http, nivel="error")
                    except Exception as err:
                        falhas_rede_consecutivas += 1
                        err_sanitizado = sanitizar_segredos_log(err)
                        print(f"⚠️ [HEARTBEAT ch{channel.channel_index}] Sem resposta do NOC:", err_sanitizado)
                        channel.registrar_evento(
                            "heartbeat",
                            f"[Canal {channel.channel_index}] Sem resposta do NOC: {err_sanitizado}",
                            nivel="warn",
                        )
                        if (
                            channel.channel_index == 1
                            and falhas_rede_consecutivas >= 3
                            and falhas_rede_consecutivas % 3 == 0
                        ):
                            self._tentar_recuperar_rede()
            except Exception as err_loop:
                print(f"⚠️ [HEARTBEAT ch{channel.channel_index}] Erro inesperado no loop de heartbeat: {err_loop}")

            espera = (
                FAST_POLL_INTERVAL_SECONDS
                if time.monotonic() < self.fast_poll_ate
                else DEFAULT_HEARTBEAT_SECONDS
            )
            time.sleep(espera)

    def _enviar_resultado_comando(self, channel, cmd_id, status_cmd, output_texto, meta=None):
        """Envia imediatamente o resultado do comando remoto para o NOC usando o token do canal."""
        try:
            cmd_res = {
                "id": cmd_id,
                "status": status_cmd,
                "output": sanitizar_segredos_log(output_texto or "")[:8000],
            }
            if isinstance(meta, dict) and meta:
                cmd_res["meta"] = _sanitizar_estrutura(meta)

            self.http.post(
                f"{BASE_WEB_URL}/api/totem/heartbeat",
                headers={
                    "Authorization": f"Bearer {channel.token_autenticacao}",
                    "Content-Type": "application/json",
                },
                json={
                    "camera_online": bool(channel.camera_online or not channel.rtsp_url),
                    "host_id": self.host_id,
                    "canal_indice": channel.channel_index,
                    "gpio_pin": channel.gpio_pin,
                    "command_result": cmd_res,
                },
                timeout=(5, 15),
            )
        except Exception as err:
            print(f"⚠️ [NOC CMD ch{channel.channel_index}] Falha ao devolver resultado: {sanitizar_segredos_log(err)}")

    def _calcular_sha256_arquivo(self, caminho):
        """Calcula SHA-256 normalizado em LF para bater com o hash publicado pelo servidor OTA."""
        try:
            conteudo = Path(caminho).read_text(encoding="utf-8").replace("\r\n", "\n")
            return hashlib.sha256(conteudo.encode("utf-8")).hexdigest()
        except Exception:
            return None

    def _executar_atualizacao_ota(self, channel, cmd_id):
        """Baixa o pacote oficial de /api/totem/release, valida SHA-256 + sintaxe e substitui atomicamente."""
        res = self.http.get(
            f"{BASE_WEB_URL}/api/totem/release",
            headers={"Authorization": f"Bearer {channel.token_autenticacao}"},
            timeout=(5, 30),
        )
        if res.status_code != 200:
            detalhe = sanitizar_segredos_log(res.text[:240])
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                f"Servidor OTA rejeitou download (HTTP {res.status_code}): {detalhe}",
            )
            return

        dados = res.json()
        remote_version = str(dados.get("version") or "").strip() or "desconhecida"
        arquivos_remotos = dados.get("files") or {}
        py_info = arquivos_remotos.get("totem_fox.py")
        if not isinstance(py_info, dict) or not py_info.get("content") or not py_info.get("sha256"):
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                "Pacote OTA inválido retornado pelo servidor (totem_fox.py ausente).",
            )
            return

        script_atual = Path(__file__).resolve()
        app_dir = script_atual.parent
        alvos = [("totem_fox.py", script_atual, 0o750)]
        if "display.html" in arquivos_remotos:
            alvos.append(("display.html", app_dir / "display.html", 0o644))

        alteracoes = []
        for nome, destino, modo in alvos:
            info = arquivos_remotos.get(nome)
            if not isinstance(info, dict) or not info.get("content") or not info.get("sha256"):
                continue
            conteudo_norm = str(info["content"]).replace("\r\n", "\n")
            sha_esperado = str(info["sha256"]).strip().lower()
            sha_calculado = hashlib.sha256(conteudo_norm.encode("utf-8")).hexdigest()
            if sha_calculado != sha_esperado:
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "failed",
                    f"Integridade SHA-256 inválida para {nome} (esperado {sha_esperado[:12]}, obtido {sha_calculado[:12]}).",
                )
                return

            sha_local = self._calcular_sha256_arquivo(destino)
            if sha_local != sha_esperado:
                alteracoes.append((nome, destino, modo, conteudo_norm))

        if not alteracoes:
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "completed",
                f"Totem já está atualizado na versão v{remote_version} ({(self.daemon_sha256 or '')[:12]}).",
            )
            return

        # 1. Gravar arquivos temporários e validar sintaxe Python ANTES de substituir
        temporarios = []
        try:
            for nome, destino, modo, conteudo_norm in alteracoes:
                tmp_path = destino.with_name(f".{destino.name}.ota_tmp")
                tmp_path.write_text(conteudo_norm, encoding="utf-8", newline="\n")
                os.chmod(tmp_path, modo)
                temporarios.append((nome, destino, tmp_path))

                if nome == "totem_fox.py":
                    chk = subprocess.run(
                        [sys.executable, "-m", "py_compile", str(tmp_path)],
                        capture_output=True,
                        text=True,
                        timeout=15,
                    )
                    if chk.returncode != 0:
                        erro_sintaxe = sanitizar_segredos_log((chk.stderr or chk.stdout or "").strip())
                        raise RuntimeError(f"Validação py_compile falhou: {erro_sintaxe}")

            # 2. Backup + substituição atômica
            nomes_aplicados = []
            for nome, destino, tmp_path in temporarios:
                if destino.exists():
                    try:
                        shutil.copy2(destino, destino.with_name(f"{destino.name}.bak"))
                    except Exception:
                        pass
                os.replace(tmp_path, destino)
                nomes_aplicados.append(nome)
        except Exception as err:
            for _, _, tmp_path in temporarios:
                try:
                    if tmp_path.exists():
                        tmp_path.unlink()
                except Exception:
                    pass
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                f"Falha ao aplicar atualização OTA (versão atual mantida intacta): {sanitizar_segredos_log(err)}",
            )
            return

        resumo = ", ".join(nomes_aplicados)
        self._enviar_resultado_comando(
            channel,
            cmd_id,
            "completed",
            f"Atualização OTA concluída: v{TOTEM_VERSION} → v{remote_version} ({resumo}). Reiniciando serviço...",
        )
        time.sleep(1.5)
        self.executando = False
        os._exit(1)

    def _capturar_snapshot_canal(self, channel):
        """Extrai 1 frame JPEG (640px) do último segmento em RAM ou do RTSP para preview no NOC."""
        tmp_jpg = channel.work_dir / f"snap_ch{channel.channel_index}_{int(time.time() * 1000)}.jpg"
        channel.work_dir.mkdir(parents=True, exist_ok=True)
        try:
            origem = None
            segmentos = sorted(channel.buffer_dir.glob("seg_*.ts"), key=os.path.getmtime)
            if len(segmentos) >= 2:
                origem = str(segmentos[-2])
            elif segmentos:
                origem = str(segmentos[-1])

            cmd = None
            if origem:
                cmd = [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-skip_frame", "nokey",
                    "-i", origem,
                    "-vframes", "1",
                    "-vf", "scale=640:-2",
                    "-q:v", "6",
                    str(tmp_jpg),
                ]
            elif channel.rtsp_url:
                cmd = [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-rtsp_transport", "tcp",
                    "-i", channel.rtsp_url,
                    "-vframes", "1",
                    "-vf", "scale=640:-2",
                    "-q:v", "6",
                    str(tmp_jpg),
                ]
            else:
                return None, "Nenhuma câmera RTSP configurada nem segmentos em RAM neste canal."

            r = subprocess.run(cmd, capture_output=True, text=True, timeout=14)
            if r.returncode != 0 or not tmp_jpg.exists() or tmp_jpg.stat().st_size < 500:
                detalhe = sanitizar_segredos_log((r.stderr or r.stdout or "Falha ao extrair frame.").strip())
                return None, f"Não foi possível capturar snapshot: {detalhe}"

            raw = tmp_jpg.read_bytes()
            b64 = base64.b64encode(raw).decode("ascii")
            if len(b64) > MAX_SNAPSHOT_B64_CHARS:
                return None, f"Snapshot excedeu o limite seguro ({len(raw) // 1024} KB)."
            return b64, f"Snapshot capturado com sucesso ({len(raw) / 1024:.1f} KB)."
        except Exception as err:
            return None, f"Erro ao capturar snapshot: {sanitizar_segredos_log(err)}"
        finally:
            self._remover_arquivos_locais(tmp_jpg)

    def _descobrir_cameras_lan(self):
        """Escaneia sub-redes cabeadas locais e tabela ARP testando porta RTSP 554 em paralelo."""
        candidatos = set()
        subnets_info = []

        # 1. Tabela ARP atual (descoberta instantânea)
        try:
            r_arp = subprocess.run(["ip", "neigh", "show"], capture_output=True, text=True, timeout=5)
            if r_arp.returncode == 0:
                for ln in r_arp.stdout.splitlines():
                    partes = ln.split()
                    if partes and _validar_ip_privado(partes[0]):
                        candidatos.add(partes[0])
        except Exception:
            pass

        # 2. Sub-redes IPv4 das interfaces locais (limita a /24 para velocidade)
        ips_locais = set()
        try:
            r_addr = subprocess.run(["ip", "-4", "-o", "addr", "show"], capture_output=True, text=True, timeout=5)
            if r_addr.returncode == 0:
                for ln in r_addr.stdout.splitlines():
                    m = re.search(r"^\d+:\s+(\S+)\s+inet\s+(\d+\.\d+\.\d+\.\d+/\d+)", ln)
                    if not m:
                        continue
                    iface, cidr = m.group(1), m.group(2)
                    if iface == "lo":
                        continue
                    try:
                        iface_net = ipaddress.IPv4Interface(cidr)
                        ips_locais.add(str(iface_net.ip))
                        if not iface_net.ip.is_private:
                            continue
                        net = iface_net.network
                        # Se rede > /24, restringe ao /24 onde o Pi está
                        if net.prefixlen < 24:
                            net = ipaddress.IPv4Network(f"{iface_net.ip}/24", strict=False)
                        subnets_info.append(f"{iface}={net}")
                        for host_ip in net.hosts():
                            candidatos.add(str(host_ip))
                    except Exception:
                        continue
        except Exception:
            pass

        # 3. IPs já configurados nas URLs RTSP dos canais
        for ch in self.channels:
            if ch.rtsp_url:
                try:
                    h = urlparse(ch.rtsp_url).hostname
                    if h and _validar_ip_privado(h):
                        candidatos.add(h)
                except Exception:
                    pass

        candidatos -= ips_locais
        lista_ips = sorted(candidatos)[:260]

        def testar_porta_554(ip_str):
            t0 = time.monotonic()
            try:
                with socket.create_connection((ip_str, 554), timeout=0.6):
                    ms = int((time.monotonic() - t0) * 1000)
                    return {"ip": ip_str, "port": 554, "latency_ms": ms}
            except Exception:
                return None

        encontradas = []
        if lista_ips:
            with ThreadPoolExecutor(max_workers=32) as pool:
                futs = [pool.submit(testar_porta_554, ip_str) for ip_str in lista_ips]
                for fut in as_completed(futs):
                    res = fut.result()
                    if res:
                        encontradas.append(res)

        encontradas.sort(key=lambda item: tuple(int(p) for p in item["ip"].split(".")))
        return encontradas, subnets_info

    def _executar_rollback_ota(self, channel, cmd_id):
        """Restaura totem_fox.py.bak (e display.html.bak) após validar py_compile."""
        script_atual = Path(__file__).resolve()
        bak_py = script_atual.with_name(f"{script_atual.name}.bak")
        if not bak_py.exists():
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                "Nenhum backup OTA anterior (totem_fox.py.bak) encontrado neste Raspberry Pi.",
            )
            return

        chk = subprocess.run(
            [sys.executable, "-m", "py_compile", str(bak_py)],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if chk.returncode != 0:
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                f"Backup OTA corrompido (py_compile falhou): {sanitizar_segredos_log(chk.stderr or chk.stdout)}",
            )
            return

        shutil.copy2(bak_py, script_atual)
        os.chmod(script_atual, 0o750)
        bak_disp = script_atual.parent / "display.html.bak"
        if bak_disp.exists():
            try:
                shutil.copy2(bak_disp, script_atual.parent / "display.html")
            except Exception:
                pass

        self._enviar_resultado_comando(
            channel,
            cmd_id,
            "completed",
            "Rollback OTA aplicado com sucesso a partir de totem_fox.py.bak. Reiniciando serviço...",
        )
        time.sleep(1.5)
        self.executando = False
        os._exit(1)

    def _executar_replay_teste_remoto(self, channel, cmd_id):
        """Executa recorte + upload de teste ponta a ponta na quadra e devolve link da jogada."""
        if not channel.esta_vinculado():
            self._enviar_resultado_comando(channel, cmd_id, "failed", "Canal não vinculado para teste de replay.")
            return

        channel.work_dir.mkdir(parents=True, exist_ok=True)
        carimbo = int(time.time() * 1000)
        caminho_final = channel.work_dir / f"teste_ch{channel.channel_index}_{carimbo}.mp4"
        caminho_thumb = channel.work_dir / f"teste_ch{channel.channel_index}_{carimbo}.jpg"
        concat_list = channel.work_dir / f"concat_teste_ch{channel.channel_index}_{carimbo}.txt"
        arquivos_staging = [concat_list]

        try:
            segmentos = sorted(channel.buffer_dir.glob("seg_*.ts"), key=os.path.getmtime)
            fechados = segmentos[:-1] if len(segmentos) >= 2 else segmentos
            ultimos = fechados[-6:]  # ~12s rápidos para validação ponta a ponta
            if not ultimos:
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "failed",
                    "Nenhum segmento de vídeo disponível no buffer RAM da câmera. Verifique se a câmera está online.",
                )
                return

            lista_concat = []
            for idx_seg, seg in enumerate(ultimos):
                staging_seg = channel.work_dir / f"tst_{carimbo}_{idx_seg:02d}.ts"
                try:
                    os.link(str(seg), str(staging_seg))
                except OSError:
                    shutil.copy2(str(seg), str(staging_seg))
                arquivos_staging.append(staging_seg)
                lista_concat.append(staging_seg)

            with self.remux_semaphore:
                self._remux_segmentos_mp4(channel, lista_concat, caminho_final, timeout=35)

                self._validar_mp4_bruto(caminho_final)
                self._gerar_thumbnail(caminho_final, caminho_thumb)

            with self.lock_upload_http:
                id_replay = self._enviar_para_nuvem(
                    channel,
                    caminho_final,
                    caminho_thumb if caminho_thumb.exists() else None,
                )

            url_jogada = f"{BASE_WEB_URL}/jogada?id={id_replay}"
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "completed",
                f"Replay de teste gravado e enviado com sucesso!\nCanal: {channel.channel_index} ({channel.nome_quadra})\nID: {id_replay}\nLink: {url_jogada}",
                meta={"replay_id": str(id_replay), "url_jogada": url_jogada},
            )
        except Exception as err:
            self._enviar_resultado_comando(
                channel,
                cmd_id,
                "failed",
                f"Falha no replay de teste ponta a ponta: {sanitizar_segredos_log(err)}",
            )
        finally:
            self._remover_arquivos_locais(caminho_final, caminho_thumb, *arquivos_staging)

    def _executar_self_heal(self, channel, cmd_id):
        """Runbook automático: checa relógio, rede cabeada, câmera RTSP, RAM /dev/shm e fila offline."""
        passos = []
        linhas = [f"=== Auto-Fix Fox Replay (Canal {channel.channel_index} · {channel.nome_quadra}) ==="]

        # 1. Relógio NTP
        tel = self._coletar_telemetria_host()
        if tel.get("clock_synced") is False:
            if self._syshelper_ativo():
                res_clk, err_clk = self._invocar_syshelper("sync_clock", timeout=20)
                ok_clk = bool(res_clk and res_clk.get("status") == "completed")
                passos.append({"step": "Relógio NTP", "ok": ok_clk, "detail": "Sincronização acionada" if ok_clk else (err_clk or "Falha")})
            else:
                passos.append({"step": "Relógio NTP", "ok": False, "detail": "Dessincronizado (syshelper não instalado)"})
        else:
            passos.append({"step": "Relógio NTP", "ok": True, "detail": "Relógio sincronizado"})

        # 2. Link Ethernet / Rede
        carrier = tel.get("eth_carrier")
        spd = tel.get("eth_speed_mbps")
        if carrier is False:
            passos.append({"step": "Cabo Ethernet", "ok": False, "detail": f"Interface {tel.get('net_iface', 'eth0')} sem link físico (carrier=0)"})
        elif spd and spd <= 10:
            passos.append({"step": "Cabo Ethernet", "ok": False, "detail": f"Link degradado em {spd} Mbps — revisar cabo/switch"})
        else:
            passos.append({"step": "Cabo Ethernet", "ok": True, "detail": f"{tel.get('net_iface', 'eth0')} {spd or '?'} Mbps · IP {tel.get('ip_local', 'n/a')}"})

        # 3. Limpeza de órfãos em /dev/shm
        ratio_shm, usado_mb, total_mb = self._obter_uso_shm()
        if ratio_shm > 0.70:
            self._verificar_e_limpar_shm()
            ratio_shm, usado_mb, total_mb = self._obter_uso_shm()
        passos.append({"step": "Memória /dev/shm", "ok": ratio_shm <= 0.85, "detail": f"{usado_mb:.1f}/{total_mb:.1f} MB ({ratio_shm * 100:.0f}%)"})

        # 4. Câmera RTSP + reinício se offline/congelada
        if channel.rtsp_url:
            segs = list(channel.buffer_dir.glob("seg_*.ts"))
            fresco = False
            if segs:
                mais_rec = max(s.stat().st_mtime for s in segs)
                fresco = (time.time() - mais_rec) <= 22
            if not channel.camera_online or not fresco:
                channel.reiniciar_ffmpeg()
                time.sleep(5)
                segs_pos = list(channel.buffer_dir.glob("seg_*.ts"))
                ok_cam = len(segs_pos) > 0
                passos.append({
                    "step": "Captura Câmera RTSP",
                    "ok": ok_cam,
                    "detail": "FFmpeg reiniciado e gravando segmentos" if ok_cam else "FFmpeg reiniciado mas ainda sem segmentos (verificar energia/IP da câmera)",
                })
            else:
                passos.append({"step": "Captura Câmera RTSP", "ok": True, "detail": f"Ativa ({len(segs)} segmentos em RAM)"})
        else:
            passos.append({"step": "Captura Câmera RTSP", "ok": False, "detail": "Nenhuma URL RTSP configurada"})

        # 5. Energia / Temperatura
        if tel.get("undervoltage_now") or tel.get("undervoltage_past"):
            passos.append({"step": "Alimentação Elétrica", "ok": False, "detail": f"Subtensão detectada ({tel.get('throttled_hex')}) — revisar fonte 5V/3A"})
        else:
            temp_c = tel.get("cpu_temp_c")
            ok_temp = temp_c is None or temp_c < 78.0
            passos.append({"step": "Energia & Temperatura", "ok": ok_temp, "detail": f"CPU {temp_c if temp_c is not None else 'n/a'} °C"})

        # 6. Acordar fila offline se houver pendentes
        fila_qtd = self._contar_fila_offline_canal(channel)
        if fila_qtd > 0:
            channel.pausado_offline_ate = 0.0
            self.evento_rede_restaurada.set()
            passos.append({"step": "Fila Offline", "ok": True, "detail": f"{fila_qtd} vídeo(s) pendente(s) — envio imediato acionado"})
        else:
            passos.append({"step": "Fila Offline", "ok": True, "detail": "Sem vídeos presos na fila"})

        for p in passos:
            icone = "✅" if p["ok"] else "❌"
            linhas.append(f"{icone} {p['step']}: {p['detail']}")

        tudo_ok = all(p["ok"] for p in passos)
        self._enviar_resultado_comando(
            channel,
            cmd_id,
            "completed",
            "\n".join(linhas),
            meta={"autofix_steps": passos, "all_ok": tudo_ok},
        )

    def _executar_comando_remoto(self, channel, cmd_id, action, payload=None):
        """Executa apenas ações seguras da allowlist solicitadas pelo NOC /admin."""
        payload = payload if isinstance(payload, dict) else {}
        if action in HOST_SCOPED_ACTIONS:
            with self.lock_comando_host:
                if cmd_id in self.comandos_host_executados:
                    print(f"ℹ️ [NOC CMD ch{channel.channel_index}] Comando de host '{action}' (id={cmd_id}) já executado.")
                    return
                self.comandos_host_executados.add(cmd_id)
                if len(self.comandos_host_executados) > 100:
                    self.comandos_host_executados = set(list(self.comandos_host_executados)[-50:])
                self._executar_acao_comando_remoto(channel, cmd_id, action, payload)
            return

        self._executar_acao_comando_remoto(channel, cmd_id, action, payload)

    def _executar_acao_comando_remoto(self, channel, cmd_id, action, payload=None):
        payload = payload if isinstance(payload, dict) else {}
        print(f"🛠️ [NOC CMD ch{channel.channel_index}] Executando '{action}' (id={cmd_id})...")
        try:
            if action == "status":
                tel = self._coletar_telemetria_host()
                linhas = [
                    f"=== Versão Daemon ===\nv{TOTEM_VERSION} ({(self.daemon_sha256 or 'n/a')[:12]}) | host_id={self.host_id} | syshelper={tel.get('syshelper_ready')}"
                ]
                for titulo, cmd in [
                    ("Uptime", ["uptime", "-p"]),
                    ("Memória", ["free", "-h"]),
                    ("Disco", ["df", "-h", "/", "/dev/shm", "/var/lib/foxreplay"]),
                    ("IPs", ["hostname", "-I"]),
                    ("Serviço", ["systemctl", "is-active", "foxreplay"]),
                ]:
                    try:
                        r = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
                        linhas.append(f"=== {titulo} ===\n{(r.stdout or r.stderr).strip()}")
                    except Exception as e:
                        linhas.append(f"=== {titulo} ===\nErro: {e}")
                if tel.get("cpu_temp_c") is not None:
                    linhas.append(
                        f"=== Hardware & Rede Cabeada ===\n"
                        f"CPU: {tel.get('cpu_temp_c')} °C | Throttled: {tel.get('throttled_hex', 'n/a')} | "
                        f"Interface: {tel.get('net_iface', 'n/a')} (carrier={tel.get('eth_carrier')}, {tel.get('eth_speed_mbps', '?')} Mbps) | "
                        f"Relógio NTP: {tel.get('clock_synced')} | Arduino: {tel.get('arduino_connected')}"
                    )
                linhas.append(self._resumo_canais_e_shm())
                self._enviar_resultado_comando(channel, cmd_id, "completed", "\n\n".join(linhas))

            elif action == "logs":
                source = str(payload.get("source") or "daemon").strip().lower()
                try:
                    num_lines = int(payload.get("lines", 60))
                except (TypeError, ValueError):
                    num_lines = 60
                num_lines = max(20, min(250, num_lines))

                if source == "network":
                    cmd_log = ["journalctl", "-u", "NetworkManager", "-u", "foxreplay-netguard", "-n", str(num_lines), "--no-pager"]
                elif source == "power":
                    if self._syshelper_ativo():
                        res_sh, err_sh = self._invocar_syshelper("diag_system", timeout=20)
                        if res_sh:
                            self._enviar_resultado_comando(channel, cmd_id, res_sh.get("status", "completed"), res_sh.get("output", ""))
                            return
                    cmd_log = ["journalctl", "-k", "-n", str(num_lines), "--no-pager"]
                elif source == "kiosk":
                    cmd_log = ["journalctl", "-u", "foxreplay-kiosk", "-n", str(num_lines), "--no-pager"]
                else:
                    cmd_log = ["journalctl", "-u", "foxreplay", "-n", str(num_lines), "--no-pager"]

                r = subprocess.run(cmd_log, capture_output=True, text=True, timeout=12)
                out = sanitizar_credenciais_rtsp((r.stdout or r.stderr or "Sem logs disponíveis.").strip())
                self._enviar_resultado_comando(channel, cmd_id, "completed", out)

            elif action == "self_heal":
                self._executar_self_heal(channel, cmd_id)

            elif action == "capture_snapshot":
                b64, msg = self._capturar_snapshot_canal(channel)
                if b64:
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "completed",
                        f"{msg} (Canal {channel.channel_index} · {channel.nome_quadra})",
                        meta={"snapshot_b64": b64, "mime": "image/jpeg"},
                    )
                else:
                    self._enviar_resultado_comando(channel, cmd_id, "failed", msg)

            elif action == "scan_cameras":
                encontradas, subnets = self._descobrir_cameras_lan()
                linhas = [f"=== Sub-redes analisadas ===\n{', '.join(subnets) or 'Tabela ARP local'}"]
                if encontradas:
                    linhas.append(
                        "=== Câmeras RTSP (porta 554 aberta) ===\n"
                        + "\n".join(f"• {c['ip']}:554 ({c['latency_ms']} ms)" for c in encontradas)
                    )
                else:
                    linhas.append("=== Câmeras RTSP (porta 554 aberta) ===\nNenhuma câmera respondeu na porta 554. Verifique alimentação PoE e cabos.")
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    "\n\n".join(linhas),
                    meta={"cameras_found": encontradas},
                )

            elif action == "ping_host":
                alvo_ip = str(payload.get("host") or "").strip()
                if not _validar_ip_privado(alvo_ip):
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "failed",
                        "IP inválido: informe um endereço IPv4 privado da rede local (ex.: 192.168.1.1 ou 192.168.4.137).",
                    )
                    return
                p = subprocess.run(["ping", "-c", "3", "-W", "2", alvo_ip], capture_output=True, text=True, timeout=10)
                status_p = "completed" if p.returncode == 0 else "failed"
                self._enviar_resultado_comando(channel, cmd_id, status_p, (p.stdout or p.stderr or "Sem resposta.").strip())

            elif action == "trigger_test_replay":
                self._executar_replay_teste_remoto(channel, cmd_id)

            elif action == "test_camera":
                linhas = [f"=== Canal Alvo ===\nCanal {channel.channel_index} ({channel.nome_quadra}) | GPIO {channel.gpio_pin}"]
                cam_host = f"192.168.4.{136 + channel.channel_index}"
                if channel.rtsp_url:
                    try:
                        parsed = urlparse(channel.rtsp_url)
                        if parsed.hostname:
                            cam_host = parsed.hostname
                    except Exception:
                        pass

                try:
                    p = subprocess.run(["ping", "-c", "2", "-W", "2", cam_host], capture_output=True, text=True, timeout=8)
                    linhas.append(f"=== Ping Câmera ({cam_host}) ===\n{(p.stdout or p.stderr).strip()}")
                except Exception as e:
                    linhas.append(f"=== Ping Câmera ({cam_host}) ===\nErro: {e}")

                if channel.rtsp_url:
                    try:
                        fp = subprocess.run(
                            [
                                "ffprobe",
                                "-v", "error",
                                "-rtsp_transport", "tcp",
                                "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate",
                                "-of", "default=noprint_wrappers=1",
                                channel.rtsp_url,
                            ],
                            capture_output=True,
                            text=True,
                            timeout=12,
                        )
                        saida_fp = sanitizar_segredos_log((fp.stdout or fp.stderr or "").strip())
                        status_fp = "OK" if fp.returncode == 0 else f"FALHA (rc={fp.returncode})"
                        linhas.append(f"=== FFprobe RTSP ({status_fp}) ===\n{saida_fp or 'Sem saída.'}")
                    except FileNotFoundError:
                        linhas.append("=== FFprobe RTSP ===\nffprobe não encontrado no sistema.")
                    except Exception as e:
                        linhas.append(f"=== FFprobe RTSP ===\nErro: {sanitizar_segredos_log(e)}")
                else:
                    linhas.append("=== FFprobe RTSP ===\nNenhuma camera_url configurada neste canal.")

                self._enviar_resultado_comando(channel, cmd_id, "completed", "\n\n".join(linhas))

            elif action == "diag_network":
                tel = self._coletar_telemetria_host()
                linhas = [
                    f"=== Resumo Ethernet ===\nInterface: {tel.get('net_iface', 'n/a')} | Carrier: {tel.get('eth_carrier')} | "
                    f"Velocidade: {tel.get('eth_speed_mbps', '?')} Mbps | IP: {tel.get('ip_local', 'n/a')} | "
                    f"Gateway: {tel.get('gateway_ip', 'n/a')} | Relógio NTP: {tel.get('clock_synced')}"
                ]
                cam_hosts = []
                for ch in self.channels:
                    host_ch = None
                    if ch.rtsp_url:
                        try:
                            host_ch = urlparse(ch.rtsp_url).hostname
                        except Exception:
                            host_ch = None
                    if host_ch:
                        cam_hosts.append((ch.channel_index, host_ch))

                comandos_diag = [
                    ("Interfaces IP", ["ip", "-br", "addr"]),
                    ("Rota Padrão", ["ip", "route", "show", "default"]),
                    ("Interfaces (nmcli)", ["nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]),
                ]
                if tel.get("gateway_ip") and _validar_ip_privado(tel["gateway_ip"]):
                    comandos_diag.append((f"Ping Gateway ({tel['gateway_ip']})", ["ping", "-c", "2", "-W", "2", tel["gateway_ip"]]))
                for idx_ch, host_ch in cam_hosts:
                    comandos_diag.append((f"Ping Câmera ch{idx_ch} ({host_ch})", ["ping", "-c", "2", "-W", "2", host_ch]))

                for titulo, cmd in comandos_diag:
                    try:
                        r = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
                        linhas.append(f"=== {titulo} ===\n{(r.stdout or r.stderr).strip() or '(vazio)'}")
                    except FileNotFoundError:
                        linhas.append(f"=== {titulo} ===\nUtilitário indisponível.")
                    except Exception as e:
                        linhas.append(f"=== {titulo} ===\nErro: {e}")

                try:
                    t0 = time.monotonic()
                    resp_web = self.http.get(
                        f"{BASE_WEB_URL}/api/totem/release?meta=1",
                        headers={"Authorization": f"Bearer {channel.token_autenticacao}"},
                        timeout=(5, 8),
                    )
                    ms = int((time.monotonic() - t0) * 1000)
                    linhas.append(f"=== Conectividade Servidor ===\nHTTP {resp_web.status_code} em {ms} ms")
                except Exception as e:
                    linhas.append(f"=== Conectividade Servidor ===\nErro: {sanitizar_segredos_log(e)}")

                linhas.append(self._resumo_canais_e_shm())
                self._enviar_resultado_comando(channel, cmd_id, "completed", "\n\n".join(linhas))

            elif action == "list_offline_queue":
                pendentes = self._listar_pendentes_canal(channel)
                quar_dir = channel.offline_dir / "quarentena"
                quarentena = sorted(quar_dir.glob("*.mp4"), key=lambda p: p.stat().st_mtime) if quar_dir.exists() else []
                total_mb = sum(p.stat().st_size for p in pendentes if p.exists()) / (1024 * 1024)
                linhas = [
                    f"=== Fila Offline Canal {channel.channel_index} ({channel.nome_quadra}) ===",
                    f"Pendentes: {len(pendentes)} vídeo(s) ({total_mb:.1f} MB) | Quarentena: {len(quarentena)} vídeo(s)",
                ]
                for arq in pendentes[:20]:
                    mb = arq.stat().st_size / (1024 * 1024)
                    dt_s = datetime.fromtimestamp(arq.stat().st_mtime).strftime("%d/%m %H:%M:%S")
                    linhas.append(f"  • {arq.name} ({mb:.1f} MB · {dt_s})")
                if quarentena:
                    linhas.append("=== Quarentena ===")
                    for arq in quarentena[:10]:
                        mb = arq.stat().st_size / (1024 * 1024)
                        linhas.append(f"  ⚠ {arq.name} ({mb:.1f} MB)")
                self._enviar_resultado_comando(channel, cmd_id, "completed", "\n".join(linhas))

            elif action == "flush_offline_queue":
                channel.pausado_offline_ate = 0.0
                self.evento_rede_restaurada.set()
                qtd = self._contar_fila_offline_canal(channel)
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"Reenvio imediato da fila offline acionado ({qtd} vídeo(s) pendente(s) no Canal {channel.channel_index}).",
                )

            elif action == "retry_quarantine":
                quar_dir = channel.offline_dir / "quarentena"
                movidos = 0
                if quar_dir.exists():
                    for arq in list(quar_dir.glob("*.mp4")):
                        try:
                            shutil.move(str(arq), str(channel.offline_dir / arq.name))
                            th = arq.with_suffix(".jpg")
                            if th.exists():
                                shutil.move(str(th), str(channel.offline_dir / th.name))
                            movidos += 1
                        except Exception:
                            pass
                if movidos > 0:
                    channel.pausado_offline_ate = 0.0
                    self.evento_rede_restaurada.set()
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"{movidos} vídeo(s) movido(s) da quarentena de volta para a fila de envio do Canal {channel.channel_index}.",
                )

            elif action == "clear_offline_queue":
                removidos = 0
                bytes_liberados = 0
                pastas = [channel.offline_dir]
                if channel.channel_index == 1:
                    pastas.append(self.fila_offline_dir)
                for pasta in pastas:
                    if not pasta.exists():
                        continue
                    for arq in list(pasta.glob("*")):
                        if arq.is_file() and arq.suffix.lower() in (".mp4", ".jpg", ".jpeg", ".tmp"):
                            try:
                                bytes_liberados += arq.stat().st_size
                                arq.unlink()
                                removidos += 1
                            except Exception:
                                pass
                mb = bytes_liberados / (1024 * 1024)
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"Fila offline do Canal {channel.channel_index} limpa: {removidos} arquivo(s) removido(s) ({mb:.1f} MB liberados).",
                )

            elif action == "restart_camera":
                channel.reiniciar_ffmpeg()
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"FFmpeg do Canal {channel.channel_index} ({channel.nome_quadra}) reiniciado com sucesso.",
                )

            elif action in ("recover_network", "reconnect_wifi"):
                if self._syshelper_ativo():
                    res_sh, err_sh = self._invocar_syshelper(action, timeout=25)
                    if res_sh:
                        self._enviar_resultado_comando(channel, cmd_id, res_sh.get("status", "completed"), res_sh.get("output", ""))
                        return
                    self._enviar_resultado_comando(channel, cmd_id, "failed", err_sh or "Falha no syshelper.")
                    return
                self._tentar_recuperar_rede()
                r = subprocess.run(["hostname", "-I"], capture_output=True, text=True, timeout=5)
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"Renovação de rede executada. IPs atuais: {r.stdout.strip()}",
                )

            elif action == "sync_clock":
                if self._syshelper_ativo():
                    res_sh, err_sh = self._invocar_syshelper("sync_clock", timeout=20)
                    if res_sh:
                        self._enviar_resultado_comando(channel, cmd_id, res_sh.get("status", "completed"), res_sh.get("output", ""))
                        return
                    self._enviar_resultado_comando(channel, cmd_id, "failed", err_sh or "Falha ao sincronizar relógio.")
                else:
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "failed",
                        "foxreplay-syshelper.path não instalado neste Pi. Rode install_totem.sh v3.1 para habilitar sincronia remota de relógio.",
                    )

            elif action == "restart_kiosk":
                if self._syshelper_ativo():
                    res_sh, err_sh = self._invocar_syshelper("restart_kiosk", timeout=20)
                    if res_sh:
                        self._enviar_resultado_comando(channel, cmd_id, res_sh.get("status", "completed"), res_sh.get("output", ""))
                        return
                    self._enviar_resultado_comando(channel, cmd_id, "failed", err_sh or "Falha ao reiniciar Kiosk.")
                else:
                    subprocess.run(["pkill", "-f", "chromium"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
                    self._enviar_resultado_comando(channel, cmd_id, "completed", "Sinal de reinício enviado ao Chromium Kiosk.")

            elif action == "update_totem":
                self._executar_atualizacao_ota(channel, cmd_id)

            elif action == "rollback_ota":
                self._executar_rollback_ota(channel, cmd_id)

            elif action == "reset_channel_pairing":
                self._enviar_resultado_comando(
                    channel,
                    cmd_id,
                    "completed",
                    f"Pareamento do Canal {channel.channel_index} resetado. Reiniciando serviço para gerar novo código...",
                )
                self.salvar_config(
                    {"quadra_id": None, "arena_id": None, "token_autenticacao": None},
                    channel=channel,
                )
                time.sleep(1.5)
                self.executando = False
                os._exit(1)

            elif action == "restart_service":
                self._enviar_resultado_comando(channel, cmd_id, "completed", "Reiniciando serviço foxreplay...")
                time.sleep(1)
                self.executando = False
                os._exit(1)

            elif action == "reboot":
                if self._syshelper_ativo():
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "completed",
                        "Reinício seguro solicitado via foxreplay-syshelper. Reiniciando Raspberry Pi...",
                    )
                    time.sleep(1.5)
                    self._invocar_syshelper("reboot", timeout=8)
                    return

                watcher_ativo = False
                try:
                    chk_path = subprocess.run(
                        ["systemctl", "is-active", "foxreplay-reboot.path"],
                        capture_output=True,
                        text=True,
                        timeout=5,
                    )
                    watcher_ativo = chk_path.returncode == 0 and chk_path.stdout.strip() == "active"
                except Exception:
                    watcher_ativo = False

                if watcher_ativo:
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "completed",
                        "Reinício seguro solicitado via foxreplay-reboot.path. Reiniciando Raspberry Pi...",
                    )
                    time.sleep(1.5)
                    REBOOT_SENTINEL_FILE.parent.mkdir(parents=True, exist_ok=True)
                    REBOOT_SENTINEL_FILE.write_text(datetime.now(timezone.utc).isoformat(), encoding="utf-8")
                    return

                self._enviar_resultado_comando(channel, cmd_id, "completed", "Reiniciando Raspberry Pi...")
                time.sleep(2)
                r = subprocess.run(["sudo", "-n", "reboot"], capture_output=True, text=True, timeout=5)
                if r.returncode != 0:
                    detalhe = sanitizar_segredos_log((r.stderr or r.stdout or "").strip())
                    self._enviar_resultado_comando(
                        channel,
                        cmd_id,
                        "failed",
                        f"Reinício bloqueado (foxreplay-syshelper/reboot.path não instalado e NoNewPrivileges=true ativo). Rode install_totem.sh uma vez neste Pi. Detalhe: {detalhe}",
                    )

            else:
                self._enviar_resultado_comando(channel, cmd_id, "failed", f"Ação desconhecida: {action}")
        except Exception as err:
            self._enviar_resultado_comando(channel, cmd_id, "failed", f"Erro ao executar '{action}': {err}")

    # ---------------------------------------------------------
    # CAPTURA DO LANCE EM RAM (ZERO-COPY), SEMÁFORO E UPLOAD SERIALIZADO
    # ---------------------------------------------------------
    def _verificar_e_limpar_shm(self):
        """Watchdog de /dev/shm: purga órfãos >120s se uso >85% e sinaliza fallback para disco."""
        ratio, usado_mb, total_mb = self._obter_uso_shm()
        if ratio <= SHM_USAGE_THRESHOLD:
            return False

        agora = time.time()
        removidos = 0
        if GRAVACOES_DIR.exists():
            for arq in list(GRAVACOES_DIR.rglob("*")):
                if not arq.is_file():
                    continue
                try:
                    if (agora - arq.stat().st_mtime) > SHM_ORPHAN_MAX_AGE_SECONDS:
                        arq.unlink()
                        removidos += 1
                except Exception:
                    pass

        ratio_pos, usado_pos_mb, total_pos_mb = self._obter_uso_shm()
        if removidos > 0:
            print(
                f"🧹 [SHM WATCHDOG] Purgados {removidos} arquivo(s) órfão(s) em {GRAVACOES_DIR} "
                f"({usado_pos_mb:.1f}/{total_pos_mb:.1f} MB = {ratio_pos * 100:.1f}%)."
            )
        if ratio_pos > SHM_USAGE_THRESHOLD:
            print(
                f"⚠️ [SHM WATCHDOG] /dev/shm acima de 85% ({usado_pos_mb:.1f}/{total_pos_mb:.1f} MB). "
                "Gravando próximo MP4 direto na fila offline do canal para evitar OOM."
            )
            return True
        return False

    def acionar_botao_lance(self, channel=None, t0=None):
        """Disparado quando o botão físico/serial/terminal de um canal é pressionado.

        t0 = instante do toque (time.time()) capturado na origem; é a referência do corte.
        """
        if t0 is None:
            t0 = time.time()
        alvo = channel or self.canal_principal
        if not alvo.esta_vinculado():
            print(f"⚠️ [ch{alvo.channel_index}] Canal ainda não vinculado. Disparo ignorado.")
            return

        agora = time.monotonic()
        with alvo.lock_disparo:
            if (agora - alvo.ultimo_disparo_ts) < COOLDOWN_SEGUNDOS:
                restante = int(COOLDOWN_SEGUNDOS - (agora - alvo.ultimo_disparo_ts))
                print(f"[ch{alvo.channel_index}] Ignorando clique: cooldown ativo ({restante}s restantes)")
                return
            alvo.ultimo_disparo_ts = agora

        print(
            f"\n🎾 [DISPARO ch{alvo.channel_index} - {alvo.nome_quadra}] "
            f"Lance registrado em {datetime.fromtimestamp(t0).strftime('%H:%M:%S.%f')[:-3]}!"
        )
        alvo.definir_estado("gravando", "Recortando os últimos 30 segundos do seu lance...")

        threading.Thread(
            target=self.processar_e_enfileirar_lance,
            args=(alvo, t0),
            daemon=True,
        ).start()

    def _gerar_thumbnail(self, caminho_video, caminho_thumb):
        """Extrai thumbnail leve decodificando apenas keyframes (-skip_frame nokey)."""
        for tempo in ("00:00:02", "00:00:00"):
            try:
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-loglevel", "error",
                        "-skip_frame", "nokey",
                        "-ss", tempo,
                        "-i", str(caminho_video),
                        "-vframes", "1",
                        "-vf", "scale=480:-2",
                        "-q:v", "5",
                        str(caminho_thumb),
                    ],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=15,
                )
                if caminho_thumb.exists() and caminho_thumb.stat().st_size > 0:
                    return True
            except Exception:
                continue
        return False

    def _remover_arquivos_locais(self, *caminhos):
        for p in caminhos:
            if p and Path(p).exists():
                try:
                    Path(p).unlink()
                except Exception:
                    pass

    def _coletar_arquivos_offline_todos_canais(self):
        """Lista todos os arquivos da fila offline (ch_<n> e raiz legada), exceto quarentena."""
        todos = []
        if not self.fila_offline_dir.exists():
            return todos
        for arq in self.fila_offline_dir.rglob("*"):
            if not arq.is_file():
                continue
            if "quarentena" in arq.parts:
                continue
            todos.append(arq)
        return todos

    def _aplicar_teto_fila_offline(self):
        """Garante que a fila offline global entre todos os canais nunca ultrapasse 2GB (FIFO por mtime)."""
        todos = self._coletar_arquivos_offline_todos_canais()
        mp4s = sorted(
            [p for p in todos if p.suffix.lower() == ".mp4"],
            key=lambda p: p.stat().st_mtime,
        )
        total_bytes = sum(p.stat().st_size for p in todos if p.exists())

        while total_bytes > LIMITE_FILA_BYTES and mp4s:
            antigo = mp4s.pop(0)
            thumb_antiga = antigo.with_suffix(".jpg")
            self._remover_arquivos_locais(antigo, thumb_antiga)
            todos = self._coletar_arquivos_offline_todos_canais()
            total_bytes = sum(p.stat().st_size for p in todos if p.exists())

    def _mover_para_fila_offline(self, channel, caminho_final, caminho_thumb):
        """Persiste MP4 e thumbnail na fila offline dedicada do canal (/var/lib/foxreplay/pendentes/ch_<n>)."""
        channel.offline_dir.mkdir(parents=True, exist_ok=True)
        destino_vid = channel.offline_dir / caminho_final.name
        if caminho_final.exists() and caminho_final.resolve() != destino_vid.resolve():
            shutil.move(str(caminho_final), str(destino_vid))
        if caminho_thumb and caminho_thumb.exists():
            destino_th = channel.offline_dir / caminho_thumb.name
            if caminho_thumb.resolve() != destino_th.resolve():
                shutil.move(str(caminho_thumb), str(destino_th))
        self._aplicar_teto_fila_offline()

    def _enviar_para_nuvem(self, channel, caminho_video, caminho_thumb=None):
        """Solicita Signed Upload URL autenticada do canal, faz upload e registra o replay no backend."""
        headers_auth = {
            "Authorization": f"Bearer {channel.token_autenticacao}",
            "Content-Type": "application/json",
        }
        video_size = Path(caminho_video).stat().st_size
        tem_thumb = bool(caminho_thumb and Path(caminho_thumb).exists())
        thumb_size = Path(caminho_thumb).stat().st_size if tem_thumb else None

        payload_url = {
            "incluirThumbnail": tem_thumb,
            "video_size_bytes": video_size,
        }
        if tem_thumb:
            payload_url["thumbnail_size_bytes"] = thumb_size

        # 1. Solicitar Signed Upload URLs ao backend
        res_url = self.http.post(
            f"{BASE_WEB_URL}/api/totem/upload-url",
            headers=headers_auth,
            json=payload_url,
            timeout=(5, 20),
        )
        if res_url.status_code != 200:
            raise ErroHttpUpload(
                res_url.status_code,
                f"Falha ao obter URL de upload: {res_url.text[:240]}",
                retry_after=_extrair_retry_after(res_url),
            )

        dados_url = res_url.json()
        video_info = dados_url["video"]
        thumb_info = dados_url.get("thumbnail")

        # 2. Upload do MP4 via Signed URL (Supabase ou Cloudflare R2)
        headers_vid = {
            "Content-Type": "video/mp4",
            "Content-Length": str(video_size),
        }
        if video_info.get("provider") != "r2" and "r2.cloudflarestorage.com" not in video_info["signedUrl"]:
            headers_vid["x-upsert"] = "false"

        with open(caminho_video, "rb") as f_vid:
            res_up = self.http.put(
                video_info["signedUrl"],
                headers=headers_vid,
                data=f_vid,
                timeout=(10, 90),
            )
        if res_up.status_code not in (200, 201):
            raise ErroHttpUpload(
                res_up.status_code,
                f"Falha no upload do MP4: {res_up.text[:240]}",
                retry_after=_extrair_retry_after(res_up),
            )

        # 3. Upload da thumbnail JPG (opcional, não bloqueia o lance se falhar)
        thumb_public_url = None
        if tem_thumb and thumb_info:
            try:
                headers_th = {
                    "Content-Type": "image/jpeg",
                    "Content-Length": str(thumb_size),
                }
                if thumb_info.get("provider") != "r2" and "r2.cloudflarestorage.com" not in thumb_info["signedUrl"]:
                    headers_th["x-upsert"] = "false"

                with open(caminho_thumb, "rb") as f_th:
                    res_th = self.http.put(
                        thumb_info["signedUrl"],
                        headers=headers_th,
                        data=f_th,
                        timeout=(5, 25),
                    )
                if res_th.status_code in (200, 201):
                    thumb_public_url = thumb_info["publicUrl"]
            except Exception as err_th:
                print(f"⚠️ [ch{channel.channel_index}] Aviso ao enviar thumbnail:", sanitizar_segredos_log(err_th))

        # 4. Registrar replay no banco de dados via API autenticada
        res_reg = self.http.post(
            f"{BASE_WEB_URL}/api/totem/replays",
            headers=headers_auth,
            json={
                "video_url": video_info["publicUrl"],
                "thumbnail_url": thumb_public_url,
            },
            timeout=(5, 20),
        )
        if res_reg.status_code not in (200, 201):
            raise ErroHttpUpload(
                res_reg.status_code,
                f"Falha ao registrar replay: {res_reg.text[:240]}",
                retry_after=_extrair_retry_after(res_reg),
            )

        return res_reg.json().get("id")

    def _worker_upload(self):
        """Consumidor único da fila global de upload (MAX_CONCURRENT_UPLOADS = 1)."""
        while self.executando:
            try:
                channel, caminho_final, caminho_thumb = self.upload_queue.get(timeout=1.0)
            except queue.Empty:
                continue

            try:
                with self.lock_upload_http:
                    id_replay = self._enviar_para_nuvem(channel, caminho_final, caminho_thumb)
                print(f"🎉 [ch{channel.channel_index}] Replay publicado com sucesso! ID: {id_replay}")
                url_jogada = f"{BASE_WEB_URL}/jogada?id={id_replay}"
                self._remover_arquivos_locais(caminho_final, caminho_thumb)
                channel.definir_estado("pronto", "Pronta para gravar", notificar=False)
                self.registrar_replay_pronto(channel, id_replay, url_jogada)
            except Exception as err_net:
                err_net_sanitizado = sanitizar_segredos_log(err_net)
                print(
                    f"⚠️ [ch{channel.channel_index}] Sem conexão para upload imediato ({err_net_sanitizado}). "
                    "Salvando na fila offline persistente..."
                )
                channel.registrar_evento(
                    "upload",
                    f"[Canal {channel.channel_index}] Falha no upload imediato (salvo na fila offline): {err_net_sanitizado}",
                    nivel="warn",
                )
                try:
                    self._mover_para_fila_offline(channel, caminho_final, caminho_thumb)
                except Exception as err_mv:
                    print(f"⚠️ [ch{channel.channel_index}] Erro ao mover para fila offline: {err_mv}")
                    self._remover_arquivos_locais(caminho_final, caminho_thumb)
                channel.definir_estado(
                    "pronto",
                    "Lance salvo localmente! Será enviado assim que a internet voltar.",
                )
            finally:
                self.upload_queue.task_done()

    def _keyframes_segmento(self, arquivo, inicio_segmento):
        """Instantes (linha do tempo do vídeo) dos quadros-chave de um segmento .ts."""
        try:
            saida = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-select_streams", "v:0",
                    "-show_entries", "packet=pts_time,flags", "-of", "csv=p=0", str(arquivo),
                ],
                capture_output=True, text=True, timeout=10, check=True,
            ).stdout
        except Exception:
            return []
        pacotes = []
        for linha in saida.split():
            partes = linha.strip(",").split(",")
            if len(partes) < 2:
                continue
            try:
                pacotes.append((float(partes[0]), partes[1]))
            except ValueError:
                continue
        if not pacotes:
            return []
        pts_inicial = min(p for p, _ in pacotes)
        return sorted(inicio_segmento + (p - pts_inicial) for p, flags in pacotes if "K" in flags)

    def _planejar_janela_replay(self, channel, t0):
        """Calcula o corte [t0 - (DURACAO - POS), t0 + POS] na linha do tempo do vídeo.

        Mapeia o relógio do Pi para o tempo do vídeo pelo instante em que cada segmento fechou
        (mtime do .ts vs. fim do segmento na lista CSV), compensa a latência da câmera e espera
        o segmento que contém t0 + POS fechar. Retorna None se não houver lista (usa o modo antigo).
        """
        latencia = channel.latencia_camera_segundos()
        prazo = t0 + POS_CLIQUE_SEGUNDOS + latencia + (SEGMENTO_SEGUNDOS * 4)
        segmentos, offset, fim_alvo = [], None, None

        while True:
            segmentos = channel.ler_lista_segmentos()
            recentes = segmentos[-10:]
            offsets = []
            for arq, _inicio, fim in recentes:
                try:
                    offsets.append(arq.stat().st_mtime - fim)
                except OSError:
                    continue
            # O menor offset é o fechamento menos atrasado (atrasos de I/O só aumentam o valor).
            offset = min(offsets) if offsets else None
            if offset is not None:
                t0_video = t0 + latencia - offset
                fim_alvo = t0_video + POS_CLIQUE_SEGUNDOS
                if segmentos[-1][2] >= fim_alvo:
                    break
            if time.time() > prazo:
                break
            time.sleep(0.2)

        if offset is None or not segmentos:
            return None

        avisos = []
        if segmentos[-1][2] < fim_alvo:
            avisos.append("segmento pós-toque não fechou a tempo; fim antecipado")
            fim_alvo = segmentos[-1][2]
        inicio_alvo = fim_alvo - DURACAO_REPLAY_SEGUNDOS

        selecionados = [s for s in segmentos if s[2] > inicio_alvo and s[1] < fim_alvo]
        if not selecionados:
            return None
        if selecionados[0][1] > inicio_alvo + 0.5:
            avisos.append(
                f"buffer cobre só {fim_alvo - selecionados[0][1]:.1f}s (câmera reiniciou recentemente?)"
            )

        inicio_lista = selecionados[0][1]
        # Começa no quadro-chave anterior ao alvo: mantém >= 27s antes do toque (stream copy).
        chaves = [k for k in self._keyframes_segmento(selecionados[0][0], inicio_lista) if k <= inicio_alvo + 0.001]
        inicio_corte = chaves[-1] if chaves else max(inicio_lista, inicio_alvo)
        return {
            "segmentos": [s[0] for s in selecionados],
            "ss": max(0.0, inicio_corte - inicio_lista - 0.01),
            "to": fim_alvo - inicio_lista,
            "duracao_prevista": fim_alvo - inicio_corte,
            "latencia": latencia,
            "offset": offset,
            "avisos": avisos,
        }

    def processar_e_enfileirar_lance(self, channel, t0=None):
        """Recorta [t0 - 27s, t0 + 3s] do buffer em RAM (stream copy), gera thumbnail e enfileira upload."""
        if t0 is None:
            t0 = time.time()
        channel.work_dir.mkdir(parents=True, exist_ok=True)
        channel.offline_dir.mkdir(parents=True, exist_ok=True)

        buffer_canal = channel.buffer_dir
        plano = self._planejar_janela_replay(channel, t0)
        if plano is None:
            # Modo de contingência (sem lista de segmentos): espera o pós-toque e usa os últimos fechados.
            print(f"⚠️ [ch{channel.channel_index}] Lista de segmentos indisponível; usando corte aproximado.")
            espera = (t0 + POS_CLIQUE_SEGUNDOS + channel.latencia_camera_segundos() + SEGMENTO_SEGUNDOS) - time.time()
            if espera > 0:
                time.sleep(espera)
        else:
            print(
                f"✂️ [ch{channel.channel_index}] Corte: {len(plano['segmentos'])} segmentos, "
                f"~{plano['duracao_prevista']:.1f}s, termina {POS_CLIQUE_SEGUNDOS:.1f}s após o toque "
                f"(latência {plano['latencia'] * 1000:.0f} ms)"
            )
            for aviso in plano["avisos"]:
                print(f"⚠️ [ch{channel.channel_index}] {aviso}")
                channel.registrar_evento("camera", f"[Canal {channel.channel_index}] Replay: {aviso}", nivel="warn")

        fallback_disco = self._verificar_e_limpar_shm()
        destino_dir = channel.offline_dir if fallback_disco else channel.work_dir
        destino_dir.mkdir(parents=True, exist_ok=True)

        carimbo = int(time.time() * 1000)
        caminho_final = destino_dir / f"lance_ch{channel.channel_index}_{carimbo}.mp4"
        caminho_thumb = destino_dir / f"lance_ch{channel.channel_index}_{carimbo}.jpg"
        concat_list = channel.work_dir / f"concat_ch{channel.channel_index}_{carimbo}.txt"
        arquivos_staging = [concat_list]

        try:
            if plano is not None:
                origem_segmentos = plano["segmentos"]
                corte_ss, corte_to = plano["ss"], plano["to"]
            else:
                segmentos = sorted(buffer_canal.glob("seg_*.ts"), key=os.path.getmtime)
                fechados = segmentos[:-1]
                origem_segmentos = fechados[-math.ceil(DURACAO_REPLAY_SEGUNDOS / SEGMENTO_SEGUNDOS):]
                corte_ss = corte_to = None

            # Hardlink no mesmo tmpfs (0 MB extra): protege os segmentos se o buffer for limpo no meio.
            lista_para_concat = []
            for idx_seg, seg in enumerate(origem_segmentos):
                staging_seg = channel.work_dir / f"lnk_{carimbo}_{idx_seg:02d}.ts"
                try:
                    os.link(str(seg), str(staging_seg))
                except OSError:
                    shutil.copy2(str(seg), str(staging_seg))
                arquivos_staging.append(staging_seg)
                lista_para_concat.append(staging_seg)

            with self.remux_semaphore:
                if lista_para_concat:
                    self._remux_segmentos_mp4(
                        channel, lista_para_concat, caminho_final,
                        ss=corte_ss, to=corte_to, timeout=45,
                    )
                elif MODO_SIMULACAO:
                    # Fallback apenas quando FOX_MODO_SIMULACAO=1 estiver explicitamente ativo
                    subprocess.run(
                        [
                            "ffmpeg", "-y", "-loglevel", "error",
                            "-f", "lavfi",
                            "-i", f"color=c=black:s=1280x720:d={DURACAO_REPLAY_SEGUNDOS}",
                            "-c:v", "libx264", "-pix_fmt", "yuv420p",
                            "-movflags", "+faststart",
                            str(caminho_final),
                        ],
                        check=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=45,
                    )
                else:
                    print(
                        f"⚠️ [CAMERA OFFLINE ch{channel.channel_index}] Nenhum segmento disponível no buffer. "
                        "Upload bloqueado para evitar vídeo preto."
                    )
                    channel.definir_estado(
                        "camera_offline",
                        "Câmera reconectando. Tente novamente em instantes.",
                    )
                    return

                self._validar_mp4_bruto(caminho_final)
                self._gerar_thumbnail(caminho_final, caminho_thumb)

            # Enfileira no worker serializado de upload (MAX_CONCURRENT_UPLOADS = 1)
            channel.definir_estado("enviando", "Enviando lance para a nuvem...")
            self.upload_queue.put((channel, caminho_final, caminho_thumb))

        except Exception as e:
            print(f"Erro ao processar lance (ch{channel.channel_index}):", e)
            channel.registrar_evento("camera", f"[Canal {channel.channel_index}] Erro ao processar lance: {e}", nivel="error")
            self._remover_arquivos_locais(caminho_final, caminho_thumb)
            channel.definir_estado("pronto", "Não foi possível gerar o vídeo. Tente novamente.")
        finally:
            self._remover_arquivos_locais(*arquivos_staging)

    def _remux_segmentos_mp4(self, channel, segmentos, caminho_final, ss=None, to=None, timeout=45):
        """Emenda os .ts byte a byte (protocolo concat:) e corta [ss, to] sem recodificar.

        Os segmentos têm timestamps contínuos (-reset_timestamps 0), então a emenda preserva a
        linha do tempo da câmera. ss/to são relativos ao início do primeiro segmento.
        """
        entrada = "concat:" + "|".join(str(Path(s).resolve()) for s in segmentos)
        cmd = ["ffmpeg", "-y", "-loglevel", "error"]
        if ss is not None:
            cmd.extend(["-ss", f"{ss:.3f}"])
        if to is not None:
            cmd.extend(["-to", f"{to:.3f}"])
        cmd.extend(["-i", entrada, "-c", "copy"])
        if channel.audio_codec == "aac":
            cmd.extend(["-bsf:a", "aac_adtstoasc"])
        cmd.extend(["-avoid_negative_ts", "make_zero", "-movflags", "+faststart", str(caminho_final)])
        subprocess.run(
            cmd,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=timeout,
        )

    def _validar_mp4_bruto(self, caminho_video):
        """Valida com ffprobe se o MP4 bruto concatenado possui stream de vídeo íntegro antes do upload."""
        if not caminho_video.exists():
            raise RuntimeError("Arquivo MP4 bruto ausente.")
        tamanho_bytes = caminho_video.stat().st_size
        if tamanho_bytes < MIN_VIDEO_BYTES:
            raise RuntimeError("Arquivo MP4 bruto menor que 50 KB.")
        if tamanho_bytes > MAX_VIDEO_BYTES:
            raise RuntimeError("Arquivo MP4 bruto excede o limite máximo de 100 MB.")

        res = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration:stream=codec_type,codec_name,width,height",
                "-of", "json",
                str(caminho_video),
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode != 0:
            raise RuntimeError(f"ffprobe falhou ao inspecionar MP4 bruto: {res.stderr.strip()}")

        info = json.loads(res.stdout or "{}")
        streams = info.get("streams") or []
        video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
        if not video_stream:
            raise RuntimeError("MP4 bruto não possui stream de vídeo válido.")

        duracao = float((info.get("format") or {}).get("duration") or 0)
        if duracao < 3.0:
            raise RuntimeError(f"MP4 bruto muito curto ({duracao:.2f}s).")

    def _listar_pendentes_canal(self, channel):
        pendentes = []
        if channel.offline_dir.exists():
            pendentes.extend(channel.offline_dir.glob("*.mp4"))
        if channel.channel_index == 1 and self.fila_offline_dir.exists():
            pendentes.extend(self.fila_offline_dir.glob("*.mp4"))
        return sorted(pendentes, key=lambda p: p.stat().st_mtime)

    def processar_fila_offline(self):
        """Reenvia de forma serializada os lances offline de todos os canais usando o token de cada canal."""
        idx_backoff = 0
        proximo_sleep = _BACKOFF_FILA_SEGUNDOS[0]

        while self.executando:
            acordado = self.evento_rede_restaurada.wait(timeout=proximo_sleep + random.uniform(0, 5))
            if acordado:
                self.evento_rede_restaurada.clear()
                idx_backoff = 0
            proximo_sleep = _BACKOFF_FILA_SEGUNDOS[0]
            try:
                houve_pendente = False
                falha_rede_global = False

                for ch in self.channels:
                    if not self.executando or falha_rede_global:
                        break
                    if not ch.token_autenticacao:
                        continue
                    if time.monotonic() < ch.pausado_offline_ate:
                        continue

                    ch.offline_dir.mkdir(parents=True, exist_ok=True)
                    pendentes = self._listar_pendentes_canal(ch)
                    if not pendentes:
                        continue

                    houve_pendente = True
                    for video_pendente in pendentes:
                        if not self.executando:
                            break
                        thumb_pendente = video_pendente.with_suffix(".jpg")
                        try:
                            with self.lock_upload_http:
                                id_replay = self._enviar_para_nuvem(
                                    ch,
                                    video_pendente,
                                    thumb_pendente if thumb_pendente.exists() else None,
                                )
                            print(
                                f"☁️ [FILA OFFLINE ch{ch.channel_index}] Replay sincronizado com sucesso! ID: {id_replay}"
                            )
                            self._remover_arquivos_locais(video_pendente, thumb_pendente)
                            idx_backoff = 0
                        except ErroHttpUpload as err:
                            msg_err = sanitizar_segredos_log(err)
                            # Erro permanente (400/422): isola arquivo inválido na quarentena do canal
                            if err.status_code in (400, 422):
                                print(
                                    f"⚠️ [FILA OFFLINE ch{ch.channel_index}] Arquivo inválido isolado em quarentena: "
                                    f"{video_pendente.name}"
                                )
                                ch.registrar_evento(
                                    "upload",
                                    f"[Canal {ch.channel_index}] Replay offline isolado ({video_pendente.name}): {msg_err[:200]}",
                                    nivel="warn",
                                )
                                quar_dir = ch.offline_dir / "quarentena"
                                quar_dir.mkdir(parents=True, exist_ok=True)
                                try:
                                    shutil.move(str(video_pendente), str(quar_dir / video_pendente.name))
                                    if thumb_pendente.exists():
                                        shutil.move(str(thumb_pendente), str(quar_dir / thumb_pendente.name))
                                except Exception:
                                    self._remover_arquivos_locais(video_pendente, thumb_pendente)
                                continue

                            # Token revogado ou arena pausada (401/403): pausa apenas este canal por 300s
                            if err.status_code in (401, 403):
                                print(
                                    f"🔒 [FILA OFFLINE ch{ch.channel_index}] Acesso recusado (HTTP {err.status_code}). "
                                    "Pausando fila deste canal por 300s sem quarentenar."
                                )
                                ch.registrar_evento(
                                    "upload",
                                    f"[Canal {ch.channel_index}] Fila offline pausada por HTTP {err.status_code}: {msg_err[:200]}",
                                    nivel="warn",
                                )
                                ch.pausado_offline_ate = time.monotonic() + 300
                                break

                            # Rate limit (429): respeita Retry-After entre 30s e 300s
                            if err.status_code == 429:
                                espera_base = (
                                    err.retry_after
                                    if err.retry_after is not None
                                    else _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                                )
                                proximo_sleep = max(30, min(300, int(espera_base)))
                                print(
                                    f"🚦 [FILA OFFLINE ch{ch.channel_index}] Rate limit (HTTP 429). "
                                    f"Nova tentativa em {proximo_sleep}s."
                                )
                                idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                                falha_rede_global = True
                                break

                            proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                            print(
                                f"⏳ [FILA OFFLINE ch{ch.channel_index}] Erro HTTP {err.status_code} ({msg_err}). "
                                f"Nova tentativa em {proximo_sleep}s."
                            )
                            idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                            falha_rede_global = True
                            break
                        except Exception as err:
                            proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                            print(
                                f"⏳ [FILA OFFLINE ch{ch.channel_index}] Ainda sem conexão ({sanitizar_segredos_log(err)}). "
                                f"Nova tentativa em {proximo_sleep}s."
                            )
                            idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                            falha_rede_global = True
                            break

                if not houve_pendente:
                    idx_backoff = 0
            except Exception as err_fila:
                proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                print(f"⚠️ [FILA OFFLINE] Erro inesperado no loop: {sanitizar_segredos_log(err_fila)}")

    # ---------------------------------------------------------
    # ARDUINO USB SERIAL (MULTI-CANAL + RETROCOMPATÍVEL)
    # ---------------------------------------------------------
    def monitorar_arduino_serial(self):
        if not TEM_SERIAL:
            return

        print("🔍 Monitor de Arduino USB Serial iniciado...")
        while self.executando:
            portas_encontradas = glob.glob("/dev/ttyUSB*") + glob.glob("/dev/ttyACM*")
            if not portas_encontradas:
                try:
                    portas_encontradas = [p.device for p in serial.tools.list_ports.comports()]
                except Exception:
                    portas_encontradas = []

            if not portas_encontradas:
                time.sleep(3)
                continue

            porta_alvo = portas_encontradas[0]
            try:
                print(f"🔌 Conectando ao Arduino em {porta_alvo} (115200 bps)...")
                with serial.Serial(porta_alvo, 115200, timeout=1) as ser:
                    self.arduino_conectado = True
                    ser.reset_input_buffer()
                    print(f"✅ Conectado com sucesso ao Arduino em {porta_alvo}!")
                    while self.executando:
                        linha = ser.readline().decode("utf-8", errors="ignore").strip()
                        if not linha:
                            continue
                        t0_toque = time.time()  # t0 capturado assim que a linha chega

                        match_btn = _REGEX_BOTAO_SERIAL.search(linha)
                        if match_btn:
                            canal_num = int(match_btn.group(1)) if match_btn.group(1) else 1
                            alvo = self.obter_canal(canal_num) or self.canal_principal
                            print(
                                f"⚡ [ARDUINO USB] Lance acionado na porta {porta_alvo} -> "
                                f"Canal {alvo.channel_index} ({alvo.nome_quadra})!"
                            )
                            alvo.acionar_botao_lance(t0=t0_toque)
                        elif "FOX_ARDUINO_READY" in linha:
                            print(f"ℹ️ [ARDUINO] Firmware Fox ativo ({porta_alvo})")
            except Exception as e:
                self.arduino_conectado = False
                print(f"⚠️ Conexão Serial interrompida ({e}). Tentando em 3s...")
                self.registrar_evento("serial", f"Conexão Serial interrompida: {e}", nivel="warn")
                time.sleep(3)
            finally:
                self.arduino_conectado = False

    def _loop_systemd_watchdog(self):
        """Envia pulso WATCHDOG=1 ao systemd a cada 25s (compatível com WatchdogSec=90s)."""
        while self.executando:
            sd_notify("WATCHDOG=1")
            time.sleep(25)

    # ---------------------------------------------------------
    # LOOP PRINCIPAL DO SUPERVISOR
    # ---------------------------------------------------------
    def iniciar(self):
        print(
            f"🦊 Iniciando TotemSupervisor Fox Replay v{TOTEM_VERSION} "
            f"(host_id={self.host_id}, {len(self.channels)} canal(is))..."
        )
        self.iniciar_servidor_kiosk()
        sd_notify("READY=1")
        threading.Thread(target=self._loop_systemd_watchdog, daemon=True).start()

        # Worker único de upload serializado + fila offline + serial Arduino
        threading.Thread(target=self._worker_upload, daemon=True).start()
        threading.Thread(target=self.processar_fila_offline, daemon=True).start()
        threading.Thread(target=self.monitorar_arduino_serial, daemon=True).start()

        # Canais já vinculados iniciam captura RTSP e heartbeat imediatamente
        canais_pendentes = []
        for ch in self.channels:
            if ch.esta_vinculado():
                self._iniciar_operacao_canal(ch)
            else:
                canais_pendentes.append(ch)

        if self.multi_camera:
            self.publicar_status_multi()
        elif not canais_pendentes:
            self.atualizar_display_kiosk({
                "modo": "pronto",
                "mensagem": "Totem operacional e pronto para gravar!",
            })

        # Pareamento sequencial Zero-Touch em thread dedicada (não bloqueia canais já ativos)
        if canais_pendentes:
            threading.Thread(target=self._loop_pareamento_sequencial, daemon=True).start()

        # Botões GPIO independentes por canal (padrão BCM: 17, 27, 22, 23)
        if TEM_GPIO:
            for ch in self.channels:
                try:
                    botao = Button(ch.gpio_pin, pull_up=True, bounce_time=0.15)
                    # Lambda sem parâmetros obrigatórios: o gpiozero não injeta o device, e t0 é lido na borda.
                    botao.when_pressed = (lambda c=ch: c.acionar_botao_lance(t0=time.time()))
                    ch.botao_gpio = botao
                    print(
                        f"🟢 Monitorando botão físico Canal {ch.channel_index} "
                        f"({ch.nome_quadra}) no GPIO {ch.gpio_pin}"
                    )
                except Exception as e:
                    print(f"⚠️ Aviso ao inicializar GPIO {ch.gpio_pin} (ch{ch.channel_index}): {e}")

        if sys.stdin and sys.stdin.isatty():
            if self.multi_camera:
                print(
                    f"💡 Terminal interativo: pressione ENTER (Canal 1) ou digite 1..{len(self.channels)} + ENTER:"
                )
            else:
                print("💡 Pressione ENTER neste terminal para simular o toque do botão:")
            while self.executando:
                try:
                    entrada = input().strip()
                    if not entrada:
                        self.canal_principal.acionar_botao_lance()
                    elif entrada.isdigit():
                        alvo = self.obter_canal(int(entrada))
                        if alvo:
                            alvo.acionar_botao_lance()
                        else:
                            print(f"⚠️ Canal {entrada} não configurado.")
                    else:
                        print("ℹ️ Digite o número do canal (ex: 1..4) ou pressione ENTER para o Canal 1.")
                except (EOFError, KeyboardInterrupt):
                    self.executando = False
                    break
        else:
            while self.executando:
                time.sleep(1)


# Alias retrocompatível para scripts ou testes que importem TotemFox
TotemFox = TotemSupervisor


if __name__ == "__main__":
    totem = TotemSupervisor()
    totem.iniciar()
