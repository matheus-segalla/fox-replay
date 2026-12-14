#!/usr/bin/env python3
"""
FOX REPLAY — Daemon Autônomo de Gravação Edge e Totem de Quadra (v2)
Compatível com: Raspberry Pi 3B+, 4 e 5 (Raspberry Pi OS Lite / 64-bit)

Melhorias v2:
1. Autenticação segura via API do servidor (/api/totem/*) usando token_autenticacao (sem chaves Supabase no dispositivo).
2. Pareamento Zero-Touch com pair_secret e persistência automática da camera_url (RTSP) com permissão 0600.
3. Buffer circular em MPEG-TS (.ts) na RAM (/dev/shm) + exclusão do segmento aberto em escrita (zero corrupção).
4. Watchdog contínuo do FFmpeg com reinício automático e backoff exponencial se a câmera cair.
5. Geração de thumbnail JPEG leve no Edge para carregamento instantâneo no feed mobile.
6. Limpeza automática de arquivos temporários + fila offline persistente com teto de disco (500MB FIFO) e retry a cada 30s.
7. Microservidor HTTP local em 127.0.0.1:8080 para alimentar o Display Kiosk sem risco de CORS ou exposição do filesystem.
"""

import os
import re
import sys
import time
import json
import glob
import uuid
import hashlib
import random
import shutil
import threading
import subprocess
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
TOTEM_VERSION = "2.1.0"
CONFIG_FILE = Path(os.environ.get("FOX_CONFIG_FILE", "/etc/foxreplay/config.json"))
APP_DIR = Path(os.environ.get("FOX_APP_DIR", "/opt/foxreplay"))
BUFFER_DIR = Path(os.environ.get("FOX_BUFFER_DIR", "/dev/shm/fox_buffer"))
STATUS_FILE = Path(os.environ.get("FOX_STATUS_FILE", "/dev/shm/totem_status.json"))
GRAVACOES_DIR = Path(os.environ.get("FOX_GRAVACOES_DIR", "/tmp/fox_replays"))
FILA_OFFLINE_DIR = Path(os.environ.get("FOX_OFFLINE_DIR", "/var/lib/foxreplay/pendentes"))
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
DURACAO_REPLAY_SEGUNDOS = 30
COOLDOWN_SEGUNDOS = 20
LIMITE_FILA_BYTES = 2 * 1024 * 1024 * 1024  # Teto de 2GB para fila offline persistente
KIOSK_HTTP_HOST = "127.0.0.1"
KIOSK_HTTP_PORT = int(os.environ.get("FOX_KIOSK_PORT", "8080"))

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
        on_event=None,
        on_display_update=None,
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
        self.lock_ffmpeg = threading.Lock()
        self.processo_ffmpeg_buffer = None
        self.camera_online = False
        self.audio_codec = None
        self._aviso_audio_nao_aac_enviado = False
        self.ultimas_linhas_ffmpeg = deque(maxlen=6)

        self.lock_disparo = threading.Lock()
        self.ultimo_disparo_ts = 0.0
        self.lock_eventos = threading.Lock()
        self.fila_eventos = []
        self.limpar_erro_pendente = False

        self._on_event = on_event
        self._on_display_update = on_display_update
        self._is_running = is_running or (lambda: True)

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

    def _emitir_evento(self, categoria, mensagem, nivel="error", detalhes=None):
        if callable(self._on_event):
            self._on_event(categoria, mensagem, nivel=nivel, detalhes=detalhes)
            return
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

    def _limpar_segmentos_antigos(self):
        for arq in self.buffer_dir.glob("seg_*.ts"):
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
        """Sonda o codec de áudio do stream RTSP para operar 100% em remux (AAC ou -an)."""
        if not self.rtsp_url:
            self.audio_codec = None
            return None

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
                "-segment_time", "2", "-segment_wrap", "20",
                "-reset_timestamps", "1", "-flush_packets", "1",
                str(self.buffer_dir / "seg_%02d.ts"),
            ]

            modo_audio = "AAC copy" if self.audio_codec == "aac" else "sem áudio (-an)"
            print(f"🎥 [ch{self.channel_index}] Iniciando buffer circular MPEG-TS 100% remux ({modo_audio})...")
            self.processo_ffmpeg_buffer = subprocess.Popen(
                cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE
            )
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
        self.reiniciar_ffmpeg()

    def watchdog_buffer_camera(self):
        """Monitora apenas o FFmpeg e os segmentos .ts deste canal com backoff 3->6->12->24->30s."""
        if not self.rtsp_url:
            return

        backoff = 3
        camera_estava_offline = False

        while self._is_running():
            try:
                time.sleep(10)
                processo_caiu = (
                    self.processo_ffmpeg_buffer is None
                    or self.processo_ffmpeg_buffer.poll() is not None
                )

                stream_congelado = False
                segmentos = list(self.buffer_dir.glob("seg_*.ts"))
                if segmentos and not processo_caiu:
                    mais_recente = max(s.stat().st_mtime for s in segmentos)
                    if (time.time() - mais_recente) > 22:
                        stream_congelado = True

                if processo_caiu or stream_congelado:
                    self.camera_online = False
                    if processo_caiu and self.processo_ffmpeg_buffer:
                        codigo_saida = self.processo_ffmpeg_buffer.returncode
                        motivo = f"processo encerrado (código {codigo_saida})"
                    elif processo_caiu:
                        motivo = "processo não iniciado"
                    else:
                        motivo = "stream RTSP congelado"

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
                    if callable(self._on_display_update):
                        self._on_display_update({
                            "modo": "camera_offline",
                            "mensagem": "Reconectando câmera da quadra...",
                        })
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
                        if callable(self._on_display_update):
                            self._on_display_update({
                                "modo": "pronto",
                                "mensagem": "Câmera conectada e pronta para gravar!",
                            })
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


class TotemFox:
    def __init__(self):
        self.http = requests.Session()
        raw_config = self.carregar_config()
        self.config, self.is_legacy_v2 = normalizar_config_v3(raw_config)
        self.host_id = self.config["host_id"]

        self.lock_disparo = threading.Lock()
        self.ultimo_disparo_ts = 0.0
        self.executando = True
        self.arena_ativa = True
        self.lock_eventos = threading.Lock()
        self.fila_eventos = []
        self.limpar_erro_pendente = False

        self.channels = [
            CameraChannel(
                ch_cfg,
                host_id=self.host_id,
                on_event=self.registrar_evento,
                on_display_update=self.atualizar_display_kiosk,
                is_running=lambda: self.executando,
            )
            for ch_cfg in self.config["channels"]
        ]
        self.canal_principal = self.channels[0]

        self.quadra_id = self.canal_principal.quadra_id
        self.arena_id = self.canal_principal.arena_id
        self.nome_quadra = self.canal_principal.nome_quadra
        self.token_autenticacao = self.canal_principal.token_autenticacao
        self.rtsp_url = self.canal_principal.rtsp_url

        self.codigo_pareamento = None
        self.pair_secret = None
        self.daemon_sha256 = self._calcular_sha256_arquivo(Path(__file__).resolve())

        BUFFER_DIR.mkdir(parents=True, exist_ok=True)
        GRAVACOES_DIR.mkdir(parents=True, exist_ok=True)
        self.fila_offline_dir = FILA_OFFLINE_DIR
        try:
            self.fila_offline_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            self.fila_offline_dir = GRAVACOES_DIR / "pendentes"
            self.fila_offline_dir.mkdir(parents=True, exist_ok=True)

    @property
    def camera_online(self):
        return self.canal_principal.camera_online

    @camera_online.setter
    def camera_online(self, valor):
        self.canal_principal.camera_online = bool(valor)

    # ---------------------------------------------------------
    # CONFIGURAÇÃO SEGURA (chmod 0600, retrocompatível v2/v3)
    # ---------------------------------------------------------
    def carregar_config(self):
        if CONFIG_FILE.exists():
            try:
                with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception as e:
                print(f"Erro ao ler {CONFIG_FILE}: {e}")
        return {}

    def salvar_config(self, dados=None):
        CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(dados, dict):
            if "channels" in dados:
                self.config, self.is_legacy_v2 = normalizar_config_v3(dados, host_id=self.host_id)
            else:
                for campo in ("quadra_id", "arena_id", "nome_quadra", "token_autenticacao", "rtsp_url", "accent_color", "gpio_pin"):
                    if campo in dados:
                        setattr(self.canal_principal, campo, dados[campo])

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
        tmp_path = CONFIG_FILE.with_suffix(".tmp")
        fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.config, f, indent=4)
        os.replace(tmp_path, CONFIG_FILE)
        try:
            os.chmod(CONFIG_FILE, 0o600)
        except Exception:
            pass
        print("Configuração salva com segurança em", CONFIG_FILE)

    # ---------------------------------------------------------
    # DISPLAY KIOSK (ESCRITA ATÔMICA + MICROSERVIDOR LOCAL)
    # ---------------------------------------------------------
    def atualizar_display_kiosk(self, dados):
        """Grava estado de forma atômica para o display Kiosk nunca ler JSON truncado."""
        payload = dict(dados)
        payload["atualizado_em"] = int(time.time() * 1000)
        payload.setdefault("nome_quadra", self.nome_quadra)
        if self.arena_id:
            payload.setdefault("url_arena", f"{BASE_WEB_URL}/arena/{self.arena_id}")

        STATUS_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp_status = STATUS_FILE.with_suffix(".tmp")
        try:
            with open(tmp_status, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False)
            os.replace(tmp_status, STATUS_FILE)
        except Exception as e:
            print(f"Erro ao atualizar status do display: {e}")

    def iniciar_servidor_kiosk(self):
        try:
            servidor = ThreadingHTTPServer((KIOSK_HTTP_HOST, KIOSK_HTTP_PORT), KioskHTTPHandler)
            t = threading.Thread(target=servidor.serve_forever, daemon=True)
            t.start()
            print(f"🖥️ Display Kiosk HTTP ativo em http://{KIOSK_HTTP_HOST}:{KIOSK_HTTP_PORT}/")
        except Exception as e:
            print(f"⚠️ Não foi possível iniciar microservidor Kiosk ({e})")

    # ---------------------------------------------------------
    # PAREAMENTO ZERO-TOUCH AUTENTICADO (/api/totem/pair)
    # ---------------------------------------------------------
    def registrar_pareamento_pendente(self):
        """Solicita código de 6 dígitos + pair_secret ao backend."""
        while self.executando:
            try:
                res = self.http.post(f"{BASE_WEB_URL}/api/totem/pair", timeout=(5, 15))
                if res.status_code in (200, 201):
                    dados = res.json()
                    self.codigo_pareamento = dados["codigo"]
                    self.pair_secret = dados["pair_secret"]
                    print("=== TOTEM AGUARDANDO ATIVAÇÃO ===")
                    print(f"Código na tela: {self.codigo_pareamento}")
                    self.atualizar_display_kiosk({
                        "modo": "pareamento",
                        "codigo": self.codigo_pareamento,
                        "url_ativacao": f"{BASE_WEB_URL}/ativar?codigo={self.codigo_pareamento}"
                    })
                    return
                print("Erro ao iniciar pareamento:", res.status_code, res.text)
            except Exception as e:
                print("Sem conexão para iniciar pareamento (tentando novamente em 5s):", e)
            time.sleep(5)

    def aguardar_ativacao(self):
        """Consulta o backend com X-Pair-Secret até o gestor ativar o totem."""
        while self.executando and (not self.quadra_id or not self.token_autenticacao):
            if not self.codigo_pareamento or not self.pair_secret:
                self.registrar_pareamento_pendente()

            try:
                res = self.http.get(
                    f"{BASE_WEB_URL}/api/totem/pair",
                    params={"codigo": self.codigo_pareamento},
                    headers={"X-Pair-Secret": self.pair_secret},
                    timeout=(5, 10),
                )

                if res.status_code == 410:
                    print("⏱️ Código de pareamento expirado. Gerando novo código...")
                    self.codigo_pareamento = None
                    self.pair_secret = None
                    continue

                if res.status_code == 200:
                    dados = res.json()
                    if dados.get("status") == "vinculado":
                        self.quadra_id = dados.get("quadra_id")
                        self.arena_id = dados.get("arena_id")
                        self.token_autenticacao = dados.get("token_gerado")
                        self.nome_quadra = dados.get("nome_quadra") or "Quadra Ativada"
                        camera_recebida = dados.get("camera_url")

                        nova_config = {
                            "quadra_id": self.quadra_id,
                            "arena_id": self.arena_id,
                            "token_autenticacao": self.token_autenticacao,
                            "nome_quadra": self.nome_quadra,
                        }
                        if camera_recebida:
                            self.rtsp_url = camera_recebida
                            nova_config["rtsp_url"] = camera_recebida

                        self.salvar_config(nova_config)
                        print(f"✅ Totem vinculado à {self.nome_quadra} ({self.quadra_id})")
                        self.atualizar_display_kiosk({
                            "modo": "pronto",
                            "mensagem": "Totem ativado e pronto para gravar!"
                        })
                        return
            except Exception as e:
                print("Aguardando ativação:", e)
            time.sleep(3)

    # ---------------------------------------------------------
    # BUFFER CIRCULAR MPEG-TS + WATCHDOG DE CÂMERA RTSP (DELEGADO A CameraChannel)
    # ---------------------------------------------------------
    def iniciar_buffer_camera(self):
        """Inicia captura 100% remux no canal principal (e canais adicionais configurados)."""
        self.canal_principal.iniciar_buffer_camera()

    def _reiniciar_ffmpeg(self):
        self.canal_principal.reiniciar_ffmpeg()

    def registrar_evento(self, categoria, mensagem, nivel="error", detalhes=None):
        """Enfileira eventos de falha/aviso para envio ao NOC Admin no próximo heartbeat."""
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

    def watchdog_buffer_camera(self):
        """Monitora o processo FFmpeg e segmentos .ts do canal principal."""
        self.canal_principal.watchdog_buffer_camera()

    def _tentar_recuperar_rede(self):
        """Tenta reativar o Wi-Fi (wlan0) caso a internet caia e não volte automaticamente."""
        try:
            subprocess.run(["iwconfig", "wlan0", "power", "off"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
            subprocess.run(["nmcli", "device", "connect", "wlan0"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
            print("🌐 [REDE] Tentativa de reconexão do wlan0 executada.")
        except Exception:
            pass

    def enviar_heartbeat(self):
        """Reporta saúde em tempo real ao NOC (/api/totem/heartbeat) e sincroniza RTSP/pausa."""
        falhas_rede_consecutivas = 0
        while self.executando:
            try:
                if self.token_autenticacao:
                    try:
                        fila_qtd = len(list(self.fila_offline_dir.glob("*.mp4")))
                    except Exception:
                        fila_qtd = 0

                    with self.lock_eventos:
                        lote_eventos = self.fila_eventos[:15]

                    payload = {
                        "camera_online": bool(self.camera_online or not self.rtsp_url),
                        "fila_offline_qtd": fila_qtd,
                        "daemon_version": TOTEM_VERSION,
                        "host_id": self.host_id,
                        "canal_indice": self.canal_principal.channel_index,
                        "gpio_pin": self.canal_principal.gpio_pin,
                    }
                    if self.daemon_sha256:
                        payload["daemon_sha256"] = self.daemon_sha256
                    if lote_eventos:
                        payload["eventos"] = lote_eventos
                    if self.limpar_erro_pendente or self.canal_principal.limpar_erro_pendente:
                        payload["limpar_erro"] = True

                    try:
                        res = self.http.post(
                            f"{BASE_WEB_URL}/api/totem/heartbeat",
                            headers={
                                "Authorization": f"Bearer {self.token_autenticacao}",
                                "Content-Type": "application/json",
                            },
                            json=payload,
                            timeout=(5, 10),
                        )
                        if res.status_code == 200:
                            falhas_rede_consecutivas = 0
                            if lote_eventos:
                                with self.lock_eventos:
                                    self.fila_eventos = self.fila_eventos[len(lote_eventos):]
                            self.limpar_erro_pendente = False
                            self.canal_principal.limpar_erro_pendente = False

                            dados = res.json()
                            nova_ativa = dados.get("arena_ativa", True)
                            nova_camera = dados.get("camera_url")

                            if nova_camera and nova_camera != self.rtsp_url:
                                print("🔄 [HEARTBEAT] Nova URL RTSP recebida do NOC. Aplicando...")
                                self.rtsp_url = nova_camera
                                self.salvar_config({"rtsp_url": nova_camera})
                                self.canal_principal.atualizar_rtsp_url(nova_camera)

                            if nova_ativa != self.arena_ativa:
                                self.arena_ativa = nova_ativa
                                if not nova_ativa:
                                    self.atualizar_display_kiosk({
                                        "modo": "pronto",
                                        "mensagem": "Serviço temporariamente em manutenção."
                                    })
                                else:
                                    self.atualizar_display_kiosk({
                                        "modo": "pronto",
                                        "mensagem": "Totem operacional e pronto para gravar!"
                                    })

                            cmd_pendente = dados.get("pending_command")
                            if isinstance(cmd_pendente, dict) and cmd_pendente.get("id") and cmd_pendente.get("action"):
                                threading.Thread(
                                    target=self._executar_comando_remoto,
                                    args=(cmd_pendente["id"], cmd_pendente["action"]),
                                    daemon=True,
                                ).start()
                        else:
                            corpo_sanitizado = sanitizar_segredos_log(res.text[:160])
                            msg_http = f"Heartbeat rejeitado pelo NOC (HTTP {res.status_code}): {corpo_sanitizado}"
                            print(f"⚠️ [HEARTBEAT] {msg_http}")
                            self.registrar_evento("heartbeat", msg_http, nivel="error")
                    except Exception as err:
                        falhas_rede_consecutivas += 1
                        err_sanitizado = sanitizar_segredos_log(err)
                        print("⚠️ [HEARTBEAT] Sem resposta do NOC:", err_sanitizado)
                        self.registrar_evento("heartbeat", f"Sem resposta do NOC: {err_sanitizado}", nivel="warn")
                        if falhas_rede_consecutivas >= 3 and falhas_rede_consecutivas % 3 == 0:
                            self._tentar_recuperar_rede()
            except Exception as err_loop:
                print(f"⚠️ [HEARTBEAT] Erro inesperado no loop de heartbeat: {err_loop}")
            time.sleep(20)

    def _enviar_resultado_comando(self, cmd_id, status_cmd, output_texto):
        """Envia imediatamente o resultado do comando remoto para o NOC."""
        try:
            self.http.post(
                f"{BASE_WEB_URL}/api/totem/heartbeat",
                headers={
                    "Authorization": f"Bearer {self.token_autenticacao}",
                    "Content-Type": "application/json",
                },
                json={
                    "camera_online": bool(self.camera_online or not self.rtsp_url),
                    "command_result": {
                        "id": cmd_id,
                        "status": status_cmd,
                        "output": sanitizar_segredos_log(output_texto or "")[:8000],
                    },
                },
                timeout=(5, 10),
            )
        except Exception as err:
            print(f"⚠️ [NOC CMD] Falha ao devolver resultado: {sanitizar_segredos_log(err)}")

    def _calcular_sha256_arquivo(self, caminho):
        """Calcula SHA-256 normalizado em LF para bater com o hash publicado pelo servidor OTA."""
        try:
            conteudo = Path(caminho).read_text(encoding="utf-8").replace("\r\n", "\n")
            return hashlib.sha256(conteudo.encode("utf-8")).hexdigest()
        except Exception:
            return None

    def _executar_atualizacao_ota(self, cmd_id):
        """Baixa o pacote oficial de /api/totem/release, valida SHA-256 + sintaxe e substitui atomicamente."""
        res = self.http.get(
            f"{BASE_WEB_URL}/api/totem/release",
            headers={"Authorization": f"Bearer {self.token_autenticacao}"},
            timeout=(5, 30),
        )
        if res.status_code != 200:
            detalhe = sanitizar_segredos_log(res.text[:240])
            self._enviar_resultado_comando(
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
                cmd_id,
                "failed",
                f"Falha ao aplicar atualização OTA (versão atual mantida intacta): {sanitizar_segredos_log(err)}",
            )
            return

        resumo = ", ".join(nomes_aplicados)
        self._enviar_resultado_comando(
            cmd_id,
            "completed",
            f"Atualização OTA concluída: v{TOTEM_VERSION} → v{remote_version} ({resumo}). Reiniciando serviço...",
        )
        time.sleep(1.5)
        self.executando = False
        os._exit(1)

    def _executar_comando_remoto(self, cmd_id, action):
        """Executa apenas ações seguras da allowlist solicitadas pelo NOC /admin."""
        print(f"🛠️ [NOC CMD] Executando '{action}' (id={cmd_id})...")
        try:
            if action == "status":
                linhas = [f"=== Versão Daemon ===\nv{TOTEM_VERSION} ({(self.daemon_sha256 or 'n/a')[:12]})"]
                for titulo, cmd in [
                    ("Uptime", ["uptime", "-p"]),
                    ("Memória", ["free", "-h"]),
                    ("Disco", ["df", "-h", "/", "/var/lib/foxreplay"]),
                    ("IPs", ["hostname", "-I"]),
                    ("Serviço", ["systemctl", "is-active", "foxreplay"]),
                ]:
                    try:
                        r = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
                        linhas.append(f"=== {titulo} ===\n{(r.stdout or r.stderr).strip()}")
                    except Exception as e:
                        linhas.append(f"=== {titulo} ===\nErro: {e}")
                try:
                    temp_raw = Path("/sys/class/thermal/thermal_zone0/temp").read_text().strip()
                    linhas.append(f"=== Temp CPU ===\n{int(temp_raw) / 1000:.1f} °C")
                except Exception:
                    pass
                fila_qtd = len(list(self.fila_offline_dir.glob("*.mp4")))
                linhas.append(f"=== Câmera / Fila ===\ncamera_online={self.camera_online} | fila_offline={fila_qtd}")
                self._enviar_resultado_comando(cmd_id, "completed", "\n\n".join(linhas))

            elif action == "logs":
                r = subprocess.run(
                    ["journalctl", "-u", "foxreplay", "-n", "60", "--no-pager"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                )
                out = sanitizar_credenciais_rtsp((r.stdout or r.stderr or "Sem logs disponíveis.").strip())
                self._enviar_resultado_comando(cmd_id, "completed", out)

            elif action == "test_camera":
                linhas = []
                cam_host = "192.168.4.137"
                if self.rtsp_url:
                    try:
                        parsed = urlparse(self.rtsp_url)
                        if parsed.hostname:
                            cam_host = parsed.hostname
                    except Exception:
                        pass

                try:
                    p = subprocess.run(["ping", "-c", "2", "-W", "2", cam_host], capture_output=True, text=True, timeout=8)
                    linhas.append(f"=== Ping Câmera ({cam_host}) ===\n{(p.stdout or p.stderr).strip()}")
                except Exception as e:
                    linhas.append(f"=== Ping Câmera ({cam_host}) ===\nErro: {e}")

                if self.rtsp_url:
                    try:
                        fp = subprocess.run(
                            [
                                "ffprobe",
                                "-v", "error",
                                "-rtsp_transport", "tcp",
                                "-show_entries", "stream=codec_name,width,height,r_frame_rate",
                                "-of", "default=noprint_wrappers=1",
                                self.rtsp_url,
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
                    linhas.append("=== FFprobe RTSP ===\nNenhuma camera_url configurada neste totem.")

                self._enviar_resultado_comando(cmd_id, "completed", "\n\n".join(linhas))

            elif action == "diag_network":
                linhas = []
                for titulo, cmd in [
                    ("IPs", ["hostname", "-I"]),
                    ("Wi-Fi SSID", ["iwgetid", "-r"]),
                    ("Interfaces (nmcli)", ["nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"]),
                    ("Ping Câmera (192.168.4.137)", ["ping", "-c", "2", "-W", "2", "192.168.4.137"]),
                ]:
                    try:
                        r = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
                        linhas.append(f"=== {titulo} ===\n{(r.stdout or r.stderr).strip() or '(vazio)'}")
                    except FileNotFoundError:
                        linhas.append(f"=== {titulo} ===\nUtilitário indisponível.")
                    except Exception as e:
                        linhas.append(f"=== {titulo} ===\nErro: {e}")

                try:
                    t0 = time.monotonic()
                    resp_web = self.http.get(f"{BASE_WEB_URL}/api/totem/release?meta=1", headers={"Authorization": f"Bearer {self.token_autenticacao}"}, timeout=(5, 8))
                    ms = int((time.monotonic() - t0) * 1000)
                    linhas.append(f"=== Conectividade Servidor ===\nHTTP {resp_web.status_code} em {ms} ms")
                except Exception as e:
                    linhas.append(f"=== Conectividade Servidor ===\nErro: {sanitizar_segredos_log(e)}")

                self._enviar_resultado_comando(cmd_id, "completed", "\n\n".join(linhas))

            elif action == "clear_offline_queue":
                removidos = 0
                bytes_liberados = 0
                for arq in list(self.fila_offline_dir.glob("*")):
                    if arq.is_file() and arq.suffix.lower() in (".mp4", ".jpg", ".jpeg", ".tmp"):
                        try:
                            bytes_liberados += arq.stat().st_size
                            arq.unlink()
                            removidos += 1
                        except Exception:
                            pass
                mb = bytes_liberados / (1024 * 1024)
                self._enviar_resultado_comando(
                    cmd_id,
                    "completed",
                    f"Fila offline limpa: {removidos} arquivo(s) removido(s) ({mb:.1f} MB liberados).",
                )

            elif action == "restart_camera":
                self._reiniciar_ffmpeg()
                self._enviar_resultado_comando(cmd_id, "completed", "FFmpeg da câmera reiniciado com sucesso.")

            elif action == "reconnect_wifi":
                self._tentar_recuperar_rede()
                r = subprocess.run(["hostname", "-I"], capture_output=True, text=True, timeout=5)
                self._enviar_resultado_comando(
                    cmd_id,
                    "completed",
                    f"Reconexão do wlan0 executada. IPs atuais: {r.stdout.strip()}",
                )

            elif action == "update_totem":
                self._executar_atualizacao_ota(cmd_id)

            elif action == "restart_service":
                self._enviar_resultado_comando(cmd_id, "completed", "Reiniciando serviço foxreplay...")
                time.sleep(1)
                self.executando = False
                os._exit(1)

            elif action == "reboot":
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
                        cmd_id,
                        "completed",
                        "Reinício seguro solicitado via foxreplay-reboot.path. Reiniciando Raspberry Pi...",
                    )
                    time.sleep(1.5)
                    REBOOT_SENTINEL_FILE.parent.mkdir(parents=True, exist_ok=True)
                    REBOOT_SENTINEL_FILE.write_text(datetime.now(timezone.utc).isoformat(), encoding="utf-8")
                    return

                self._enviar_resultado_comando(cmd_id, "completed", "Reiniciando Raspberry Pi...")
                time.sleep(2)
                r = subprocess.run(["sudo", "-n", "reboot"], capture_output=True, text=True, timeout=5)
                if r.returncode != 0:
                    detalhe = sanitizar_segredos_log((r.stderr or r.stdout or "").strip())
                    self._enviar_resultado_comando(
                        cmd_id,
                        "failed",
                        f"Reinício bloqueado (foxreplay-reboot.path não instalado e NoNewPrivileges=true ativo). Rode install_totem.sh uma vez neste Pi para habilitar reboot remoto seguro. Detalhe: {detalhe}",
                    )

            else:
                self._enviar_resultado_comando(cmd_id, "failed", f"Ação desconhecida: {action}")
        except Exception as err:
            self._enviar_resultado_comando(cmd_id, "failed", f"Erro ao executar '{action}': {err}")

    # ---------------------------------------------------------
    # CAPTURA DO LANCE, THUMBNAIL E UPLOAD AUTENTICADO
    # ---------------------------------------------------------
    def acionar_botao_lance(self):
        """Disparado quando o botão físico é pressionado (protegido por threading.Lock)."""
        agora = time.monotonic()
        with self.lock_disparo:
            if (agora - self.ultimo_disparo_ts) < COOLDOWN_SEGUNDOS:
                restante = int(COOLDOWN_SEGUNDOS - (agora - self.ultimo_disparo_ts))
                print(f"Ignorando clique: cooldown ativo ({restante}s restantes)")
                return
            self.ultimo_disparo_ts = agora

        print(f"\n🎾 [DISPARO] Lance registrado em {datetime.now().strftime('%H:%M:%S')}!")
        self.atualizar_display_kiosk({
            "modo": "gravando",
            "mensagem": "Recortando os últimos 30 segundos do seu lance..."
        })

        threading.Thread(target=self.processar_e_enviar_lance, daemon=True).start()

    def _gerar_thumbnail(self, caminho_video, caminho_thumb):
        for tempo in ("00:00:02", "00:00:00"):
            try:
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-loglevel", "error",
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

    def _aplicar_teto_fila_offline(self):
        """Garante que a fila offline nunca ultrapasse 2GB (remove mais antigos primeiro)."""
        arquivos = sorted(self.fila_offline_dir.glob("*.mp4"), key=lambda p: p.stat().st_mtime)
        total_bytes = sum(p.stat().st_size for p in self.fila_offline_dir.glob("*") if p.is_file())

        while total_bytes > LIMITE_FILA_BYTES and arquivos:
            antigo = arquivos.pop(0)
            thumb_antiga = antigo.with_suffix(".jpg")
            self._remover_arquivos_locais(antigo, thumb_antiga)
            total_bytes = sum(p.stat().st_size for p in self.fila_offline_dir.glob("*") if p.is_file())

    def _enviar_para_nuvem(self, caminho_video, caminho_thumb=None):
        """Solicita Signed Upload URL autenticada, faz upload e registra o replay no backend."""
        headers_auth = {
            "Authorization": f"Bearer {self.token_autenticacao}",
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
                print("⚠️ Aviso ao enviar thumbnail:", sanitizar_segredos_log(err_th))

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

    def processar_e_enviar_lance(self):
        """Concatena últimos 30s+ da RAM (incluindo o segmento ativo) e publica."""
        GRAVACOES_DIR.mkdir(parents=True, exist_ok=True)
        self.fila_offline_dir.mkdir(parents=True, exist_ok=True)

        # Registra o instante exato do clique e aguarda 3.5s (~1.5s latência RTSP + 2.0s pós-clique)
        # garantindo que 100% dos vídeos incluam o aperto do botão + ~2s depois
        t_clique = time.time()
        time.sleep(3.5)

        # Confirma que o buffer em RAM recebeu escrita após t_clique + 2.0s (até +1.5s extra se houver atraso de GOP)
        buffer_canal = self.canal_principal.buffer_dir
        prazo_flush = t_clique + 5.0
        while time.time() < prazo_flush:
            segs_atuais = list(buffer_canal.glob("seg_*.ts"))
            if segs_atuais:
                ultimo_mtime = max(s.stat().st_mtime for s in segs_atuais)
                if ultimo_mtime >= (t_clique + 2.0):
                    break
            time.sleep(0.25)

        carimbo = int(time.time() * 1000)
        caminho_final = GRAVACOES_DIR / f"lance_{carimbo}.mp4"
        caminho_thumb = GRAVACOES_DIR / f"lance_{carimbo}.jpg"
        concat_list = GRAVACOES_DIR / f"concat_{carimbo}.txt"
        seg_ativo_copia = GRAVACOES_DIR / f"ativo_{carimbo}.ts"

        try:
            # Ordena segmentos MPEG-TS por data de modificação
            segmentos = sorted(buffer_canal.glob("seg_*.ts"), key=os.path.getmtime)
            lista_para_concat = []

            if segmentos:
                fechados = segmentos[:-1]
                ultimos_fechados = fechados[-15:] if len(fechados) >= 15 else fechados
                lista_para_concat.extend(ultimos_fechados)

                # Faz uma cópia instantânea do segmento ativo em escrita para não cortar os últimos segundos
                ultimo_ativo = segmentos[-1]
                try:
                    if ultimo_ativo.exists() and ultimo_ativo.stat().st_size > 0:
                        shutil.copy2(str(ultimo_ativo), str(seg_ativo_copia))
                        if seg_ativo_copia.stat().st_size > 0:
                            lista_para_concat.append(seg_ativo_copia)
                except Exception as err_cp:
                    print(f"⚠️ Aviso ao copiar segmento ativo: {err_cp}")

            if lista_para_concat:
                with open(concat_list, "w", encoding="utf-8") as f:
                    for seg in lista_para_concat:
                        f.write(f"file '{seg.resolve()}'\n")

                cmd_concat = [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-f", "concat", "-safe", "0",
                    "-i", str(concat_list),
                    "-c", "copy",
                ]
                if self.canal_principal.audio_codec == "aac":
                    cmd_concat.extend(["-bsf:a", "aac_adtstoasc"])
                cmd_concat.extend([
                    "-movflags", "+faststart",
                    str(caminho_final),
                ])

                subprocess.run(
                    cmd_concat,
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=45,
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
                print("⚠️ [CAMERA OFFLINE] Nenhum segmento de vídeo disponível no buffer. Upload bloqueado para evitar vídeo preto.")
                self.atualizar_display_kiosk({
                    "modo": "camera_offline",
                    "mensagem": "Câmera reconectando. Tente novamente em instantes."
                })
                return

            self._validar_mp4_bruto(caminho_final)
            self._gerar_thumbnail(caminho_final, caminho_thumb)

            # Tenta enviar imediatamente; se a internet caiu, salva na fila offline persistente
            try:
                id_replay = self._enviar_para_nuvem(caminho_final, caminho_thumb)
                print(f"🎉 Replay publicado com sucesso! ID: {id_replay}")
                url_jogada = f"{BASE_WEB_URL}/jogada?id={id_replay}"
                self.atualizar_display_kiosk({
                    "modo": "replay_pronto",
                    "url_jogada": url_jogada,
                    "id_replay": id_replay,
                })
                self._remover_arquivos_locais(caminho_final, caminho_thumb)
            except Exception as err_net:
                err_net_sanitizado = sanitizar_segredos_log(err_net)
                print(f"⚠️ Sem conexão para upload imediato ({err_net_sanitizado}). Salvando na fila offline persistente...")
                self.registrar_evento(
                    "upload",
                    f"Falha no upload imediato (salvo na fila offline): {err_net_sanitizado}",
                    nivel="warn",
                )
                destino_vid = self.fila_offline_dir / caminho_final.name
                shutil.move(str(caminho_final), str(destino_vid))
                if caminho_thumb.exists():
                    shutil.move(str(caminho_thumb), str(self.fila_offline_dir / caminho_thumb.name))
                self._aplicar_teto_fila_offline()
                self.atualizar_display_kiosk({
                    "modo": "pronto",
                    "mensagem": "Lance salvo localmente! Será enviado assim que a internet voltar."
                })

        except Exception as e:
            print("Erro ao processar lance:", e)
            self.registrar_evento("camera", f"Erro ao processar lance: {e}", nivel="error")
            self._remover_arquivos_locais(caminho_final, caminho_thumb)
            self.atualizar_display_kiosk({
                "modo": "pronto",
                "mensagem": "Não foi possível gerar o vídeo. Tente novamente."
            })
        finally:
            self._remover_arquivos_locais(concat_list, seg_ativo_copia)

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

    def processar_fila_offline(self):
        """Reenvia automaticamente lances salvos durante quedas de internet com backoff exponencial."""
        idx_backoff = 0
        proximo_sleep = _BACKOFF_FILA_SEGUNDOS[0]

        while self.executando:
            time.sleep(proximo_sleep + random.uniform(0, 5))
            proximo_sleep = _BACKOFF_FILA_SEGUNDOS[0]
            try:
                if not self.token_autenticacao:
                    idx_backoff = 0
                    continue

                self.fila_offline_dir.mkdir(parents=True, exist_ok=True)
                pendentes = sorted(self.fila_offline_dir.glob("*.mp4"), key=lambda p: p.stat().st_mtime)
                if not pendentes:
                    idx_backoff = 0
                    continue

                for video_pendente in pendentes:
                    thumb_pendente = video_pendente.with_suffix(".jpg")
                    try:
                        id_replay = self._enviar_para_nuvem(
                            video_pendente,
                            thumb_pendente if thumb_pendente.exists() else None,
                        )
                        print(f"☁️ [FILA OFFLINE] Replay sincronizado com sucesso! ID: {id_replay}")
                        self._remover_arquivos_locais(video_pendente, thumb_pendente)
                        idx_backoff = 0
                    except ErroHttpUpload as err:
                        msg_err = sanitizar_segredos_log(err)
                        # Erro permanente (400/422): isola arquivo inválido para não travar os demais
                        if err.status_code in (400, 422):
                            print(f"⚠️ [FILA OFFLINE] Arquivo inválido isolado em quarentena: {video_pendente.name}")
                            self.registrar_evento(
                                "upload",
                                f"Replay offline isolado ({video_pendente.name}): {msg_err[:200]}",
                                nivel="warn",
                            )
                            quar_dir = self.fila_offline_dir / "quarentena"
                            quar_dir.mkdir(parents=True, exist_ok=True)
                            try:
                                shutil.move(str(video_pendente), str(quar_dir / video_pendente.name))
                                if thumb_pendente.exists():
                                    shutil.move(str(thumb_pendente), str(quar_dir / thumb_pendente.name))
                            except Exception:
                                self._remover_arquivos_locais(video_pendente, thumb_pendente)
                            continue

                        # Token revogado ou arena pausada (401/403): pausa 300s sem quarentenar
                        if err.status_code in (401, 403):
                            print(
                                f"🔒 [FILA OFFLINE] Acesso recusado (HTTP {err.status_code}). "
                                "Pausando fila por 300s sem quarentenar."
                            )
                            self.registrar_evento(
                                "upload",
                                f"Fila offline pausada por HTTP {err.status_code}: {msg_err[:200]}",
                                nivel="warn",
                            )
                            proximo_sleep = 300
                            break

                        # Rate limit (429): respeita Retry-After entre 30s e 300s
                        if err.status_code == 429:
                            espera_base = (
                                err.retry_after
                                if err.retry_after is not None
                                else _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                            )
                            proximo_sleep = max(30, min(300, int(espera_base)))
                            print(f"🚦 [FILA OFFLINE] Rate limit (HTTP 429). Nova tentativa em {proximo_sleep}s.")
                            idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                            break

                        proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                        print(f"⏳ [FILA OFFLINE] Erro HTTP {err.status_code} ({msg_err}). Nova tentativa em {proximo_sleep}s.")
                        idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                        break
                    except Exception as err:
                        proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                        print(
                            f"⏳ [FILA OFFLINE] Ainda sem conexão ({sanitizar_segredos_log(err)}). "
                            f"Nova tentativa em {proximo_sleep}s."
                        )
                        idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                        break
            except Exception as err_fila:
                proximo_sleep = _BACKOFF_FILA_SEGUNDOS[idx_backoff]
                idx_backoff = min(idx_backoff + 1, len(_BACKOFF_FILA_SEGUNDOS) - 1)
                print(f"⚠️ [FILA OFFLINE] Erro inesperado no loop: {sanitizar_segredos_log(err_fila)}")

    # ---------------------------------------------------------
    # ARDUINO USB SERIAL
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
                    ser.reset_input_buffer()
                    print(f"✅ Conectado com sucesso ao Arduino em {porta_alvo}!")
                    while self.executando:
                        linha = ser.readline().decode("utf-8", errors="ignore").strip()
                        if not linha:
                            continue
                        if "FOX_BOTAO_PRESSIONADO" in linha:
                            print(f"⚡ [ARDUINO USB] Lance acionado na porta {porta_alvo}!")
                            self.acionar_botao_lance()
                        elif "FOX_ARDUINO_READY" in linha:
                            print(f"ℹ️ [ARDUINO] Firmware Fox ativo ({porta_alvo})")
            except Exception as e:
                print(f"⚠️ Conexão Serial interrompida ({e}). Tentando em 3s...")
                self.registrar_evento("serial", f"Conexão Serial interrompida: {e}", nivel="warn")
                time.sleep(3)

    # ---------------------------------------------------------
    # LOOP PRINCIPAL
    # ---------------------------------------------------------
    def iniciar(self):
        print("🦊 Iniciando Totem Fox Replay v2...")
        self.iniciar_servidor_kiosk()

        if not self.quadra_id or not self.token_autenticacao:
            self.registrar_pareamento_pendente()
            self.aguardar_ativacao()
        else:
            self.atualizar_display_kiosk({
                "modo": "pronto",
                "mensagem": "Totem operacional e pronto para gravar!"
            })

        self.iniciar_buffer_camera()

        threading.Thread(target=self.watchdog_buffer_camera, daemon=True).start()
        threading.Thread(target=self.enviar_heartbeat, daemon=True).start()
        threading.Thread(target=self.processar_fila_offline, daemon=True).start()
        threading.Thread(target=self.monitorar_arduino_serial, daemon=True).start()

        if TEM_GPIO:
            try:
                botao = Button(PINO_BOTAO_GPIO, pull_up=True, bounce_time=0.1)
                botao.when_pressed = self.acionar_botao_lance
                print(f"🟢 Monitorando botão físico GPIO {PINO_BOTAO_GPIO}")
            except Exception as e:
                print(f"Aviso ao inicializar GPIO: {e}")

        if sys.stdin and sys.stdin.isatty():
            print("💡 Pressione ENTER neste terminal para simular o toque do botão:")
            while self.executando:
                try:
                    input()
                    self.acionar_botao_lance()
                except (EOFError, KeyboardInterrupt):
                    self.executando = False
                    break
        else:
            while self.executando:
                time.sleep(1)


if __name__ == "__main__":
    totem = TotemFox()
    totem.iniciar()
