# Fox Replay — Plano de Arquitetura e Implementação Multi-Câmera no Raspberry Pi 3 (`MULTI_CAMERA_PI3_PLAN`)

- **Data:** 2026-12-14
- **Escopo:** Suportar **2 a 4 câmeras IP Hikvision (`DS-2CD1023G2-LIUF`) + 2 a 4 botões físicos isolados por optoacoplador PC817** em um **único Raspberry Pi 3B/3B+ (1 GB RAM, 4× Cortex-A53, Raspberry Pi OS Lite)**, mantendo **0% de re-encoding de vídeo/áudio no Edge** e 100% do overlay/transcoding na nuvem (`video-worker`), com retrocompatibilidade total para arenas que utilizam 1 câmera por totem.
- **Stack Alvo:**
  - **Edge (`FoxPi`):** `scripts/totem/totem_fox.py` (Python 3), `scripts/totem/display.html`, `scripts/totem/install_totem.sh`, `scripts/totem/config.example.json`, `scripts/totem/arduino_botao_fox/arduino_botao_fox.ino` e `docs/RASPBERRY_HARDENING.md`.
  - **Backend & Storage:** Next.js App Router (`src/app/api/totem/*`, `src/app/api/admin/dispositivos/*`, `src/app/api/admin/arenas/route.js`, `src/app/admin/page.jsx`) + Supabase + Cloudflare R2 + Upstash Redis.
  - **Banco de Dados:** PostgreSQL / Supabase (`supabase/migrations/016_multi_camera_host_metadata.sql`).
  - **Pipeline Nuvem:** `src/lib/exportQueue.js` + `video-worker/src/`.

---

## 1. Auditoria do Baseline Atual (Fatos Verificados no Repositório)

1. **Re-encoding oculto de áudio 24/7 (`scripts/totem/totem_fox.py`, linhas 408–410):**
   - `iniciar_buffer_camera()` executa atualmente `-c:v copy -c:a aac -ar 44100 -b:a 128k`.
   - Com 4 câmeras simultâneas, 4 encoders AAC em software consomem ~35–55% de CPU contínua no Cortex-A53 e geram jitter de timestamp nos segmentos MPEG-TS.
   - **Correção planejada:** Operar estritamente em remux (`-c:v copy -c:a copy` quando o stream da câmera for AAC, ou `-c:v copy -an` quando não houver áudio ou o áudio for G.711/PCM legado).

2. **Desgaste oculto do cartão microSD (`scripts/totem/totem_fox.py`, linha 59):**
   - `GRAVACOES_DIR = Path(os.environ.get("FOX_GRAVACOES_DIR", "/tmp/fox_replays"))` grava no filesystem raiz (cartão microSD, a menos que `/tmp` seja montado em `tmpfs`).
   - Em uma arena com 4 quadras (~240 replays/dia × 15–20 MB), isso gera ~4–5 GB/dia de escritas descartáveis no microSD de 32 GB.
   - **Correção planejada:** Mover `GRAVACOES_DIR` para RAM (`/dev/shm/fox_work`) com uso de hardlinks (`os.link()`) para segmentos fechados no mesmo `tmpfs`, reservando o microSD (`/var/lib/foxreplay/pendentes/ch_<n>/`) exclusivamente para a fila offline quando a internet cair.

3. **Concorrência sem limite em disparos simultâneos (`scripts/totem/totem_fox.py`, linha 980):**
   - `acionar_botao_lance()` dispara uma `threading.Thread` sem semáforo para recorte, thumbnail e upload HTTP.
   - Se 4 botões forem pressionados no mesmo instante, 4 processos FFmpeg de recorte/thumbnail + 4 uploads HTTP paralelos competiriam por CPU, RAM e interface Wi-Fi/eth0.
   - **Correção planejada:** `REMUX_SEMAPHORE = threading.Semaphore(2)` para recorte/thumbnail e fila global serializada de upload (`MAX_CONCURRENT_UPLOADS = 1`).

4. **Rate limit por IP no pareamento (`src/app/api/totem/pair/route.js`, linhas 19–23 e 88–92):**
   - `POST /api/totem/pair` limita `10 req/min` por IP e `GET /api/totem/pair` limita `40 req/min` por IP.
   - Se 4 canais fizessem polling paralelo a cada 3s (`80 req/min`), tomariam HTTP `429` do mesmo IP da arena.
   - Em contrapartida, `/api/totem/heartbeat` (`15 req/min`), `/api/totem/upload-url` (`20 req/min`), `/api/totem/replays` (`20 req/min`) e `/api/totem/release` (`10 req/min`) usam `identificador: dispositivo.id`, escalando linearmente quando cada canal é um registro próprio em `dispositivos`.
   - **Correção planejada:** Pareamento Zero-Touch sequencial no Edge (1 canal pendente por vez exibido na TV).

5. **Firewall UFW rígido para 1 IP (`docs/RASPBERRY_HARDENING.md`, linhas 45–46):**
   - Libera saída RTSP em `eth0` apenas para `192.168.4.137` (`554`/`8554`), o que bloquearia câmeras adicionais (`192.168.4.138`, `.139`, `.140`) conectadas via switch PoE.
   - **Correção planejada:** Atualizar o guia de hardening para cobrir a faixa `192.168.4.137`–`192.168.4.140` (ou sub-rede `192.168.4.0/24` nas portas `554`/`8554` de saída em `eth0`).

6. **Comandos em lote no NOC (`src/app/api/admin/dispositivos/commands/route.js`):**
   - Ações em lote (`scope: 'all' | 'outdated' | 'arena'`) enfileiram 1 comando por linha de `dispositivos`.
   - Em um Raspberry Pi com 4 dispositivos cadastrados, comandos de host (`update_totem`, `reboot`, `restart_service`, `reconnect_wifi`) seriam disparados 4× simultaneamente se não houver deduplicação por `host_id` no backend e trava de host no daemon.
   - **Correção planejada:** Deduplicação por `host_id` no backend para comandos de host + execução única protegida por lock no supervisor Edge.

7. **Pipeline Nuvem (`src/lib/brandingService.js`, `src/lib/exportQueue.js`, `video-worker/src/`):**
   - `ensureArenaBrandingVersion` já trata colisão `23505` em inserções concorrentes da mesma arena.
   - `video-worker/src/storage.js` (`downloadOverlayCached`) já realiza download atômico com escrita em arquivo temporário + `rename`.
   - `video-worker/src/processor.js` já suporta `-c:a copy` (quando AAC) e `-an` (quando sem áudio) e auto-calcula `-threads` por `Math.floor(cpuCount / WORKER_CONCURRENCY)`.
   - `video-worker/src/index.js` já possui `staggerMs` para `WORKER_CONCURRENCY > 1` e `POLL_INTERVAL_MS = 500`.
   - `src/lib/exportQueue.js` já implementa backpressure (`AUTO_PRERENDER_MAX_PENDING = 20`) e promoção `PRERENDER (10) → MANUAL (100)`.

---

## 2. Decisões Arquiteturais por Pilar

### Pilar A — Zero Re-encode, Configuração Hikvision e Orçamento de RAM (`/dev/shm`) no Pi 3

#### 1. Modo Remux Estrito
- **Captura contínua (por canal):**
  - Se `ffprobe` detectar stream de áudio `aac`: `-c:v copy -c:a copy`.
  - Se não houver áudio ou o áudio for G.711/PCM (não compatível com remux direto MP4 sem transcoding): `-c:v copy -an` + emissão de evento `warn` ao NOC (`categoria: "camera"`) orientando ajustar a câmera para `AAC` ou desabilitar áudio.
- **Recorte (por disparo):**
  - `ffmpeg -y -loglevel error -f concat -safe 0 -i concat_<ts>.txt -c copy [-bsf:a aac_adtstoasc se AAC] -movflags +faststart lance_<ts>.mp4`.
- **Thumbnail:**
  - `ffmpeg -y -loglevel error -skip_frame nokey -ss 00:00:02 -i lance_<ts>.mp4 -vframes 1 -vf scale=480:-2 -q:v 5 lance_<ts>.jpg` (decodifica apenas keyframes, fallback para `00:00:00` se vídeo < 3s).

#### 2. Configuração Recomendada nas Câmeras Hikvision (`DS-2CD1023G2-LIUF`)
| Parâmetro (Main Stream) | Valor Recomendado | Motivo Técnico |
| :--- | :--- | :--- |
| **Codec de Vídeo** | `H.264` (Main Profile) | **Desativar H.264+ / Smart Codec**, pois GOP dinâmico longo quebra cortes `-c:v copy` de 2s. |
| **Resolução** | `1920x1080` (1080p) | Alinhado ao pipeline 9:16 do `video-worker` (`crop` + `scale 1080x1920`). |
| **FPS** | `30 fps` (ou `25 fps`) | Alinhado ao `-r 30` CFR do `video-worker/src/processor.js`. |
| **Tipo de Bitrate** | **CBR** | Previsibilidade estrita de `/dev/shm` e upload sem picos de movimento. |
| **Bitrate** | **`3072 kbps`** (faixa `2500–3500 kbps`; teto `4096 kbps`) | Boa nitidez em quadra sem saturar RAM nem upload Wi-Fi. |
| **Intervalo de I-Frame (GOP)** | **`30` frames (1s @ 30fps)** (máx. `60` = 2s) | Garante que cada segmento `.ts` de 2s inicie com keyframe limpo (zero frames cinzas). |
| **Áudio** | **`AAC` (`16 kHz` ou `48 kHz`, `64 kbps`)** ou **Desligado** | Evita `G.711ulaw` padrão de fábrica que exigiria transcoding no Pi. |
| **IPs na `eth0` (Switch PoE isolado, sem gateway)** | Cam 1: `192.168.4.137`<br>Cam 2: `192.168.4.138`<br>Cam 3: `192.168.4.139`<br>Cam 4: `192.168.4.140` | Pi permanece em `192.168.4.1/24` (`ipv4.never-default yes`); `192.168.4.137` mantém 100% de compatibilidade com campo atual. |

#### 3. Orçamento de `/dev/shm` e RAM Total (Raspberry Pi 3 — 1 GB RAM)
- **Capacidade utilizável:** ~940 MB com `gpu_mem=64` (modo TV Kiosk HDMI) ou ~990 MB com `gpu_mem=16` (modo Headless).
- **Buffer circular por canal:** `-segment_time 2 -segment_wrap 20` (40s contínuos em RAM).
  - A `3072 kbps` CBR + `64 kbps` AAC + ~7% overhead MPEG-TS ≈ **`0,41 MB/s`** (`0,82 MB/fatia` → **`16,4 MB/câmera`**).
  - No teto de `4096 kbps` CBR ≈ **`21,5 MB/câmera`**.
- **Uso de `/dev/shm` com 4 câmeras ativas:**
  - 4 buffers circulares simultâneos: **`65,6 MB`** (`3 Mbps`) a **`86,0 MB`** (`4 Mbps`).
  - Staging de rajada (4 botões pressionados no mesmo segundo) em `/dev/shm/fox_work/`:
    - Segmentos fechados via hardlink `os.link()` no mesmo `tmpfs`: **`0 MB` extra**.
    - Cópia dos 4 segmentos ativos em escrita (4 × `0,85 MB`): **`3,4 MB`**.
    - 4 MP4s finais aguardando a fila serializada de upload (4 × `12 MB` @ 3 Mbps ou 4 × `15,5 MB` @ 4 Mbps): **`48–62 MB`**.
  - **Pico total em `/dev/shm` (pior cenário simultâneo):** **`117 MB`** (3 Mbps) a **`151,4 MB`** (4 Mbps).
  - **Teto configurado em `/etc/fstab`:** `tmpfs /dev/shm tmpfs defaults,noatime,nosuid,nodev,size=280M 0 0` (ou `320M` em modo headless). Mantém >125 MB de folga interna e impede que qualquer anomalia dispare o OOM Killer.

| Componente de Memória | Modo Headless (Sem HDMI/Chromium) | Modo Kiosk TV (HDMI + Chromium) |
| :--- | :---: | :---: |
| Kernel + Raspberry Pi OS Lite + systemd | ~90 MB | ~120 MB |
| 4× `ffmpeg` (`-c copy`, ~17 MB RSS cada) | ~70 MB | ~70 MB |
| 1× `totem_fox.py` Supervisor | ~35 MB | ~35 MB |
| `/dev/shm` (4 buffers + pico 4 clipes em staging) | ~117–151 MB | ~117–151 MB |
| Remux / Thumbnail transitório (máx. 2 simultâneos) | ~30 MB | ~30 MB |
| Chromium Kiosk (flags enxutas, processo único/GPU reduzida) | 0 MB | ~200–240 MB |
| **Total em Pico de Rajada** | **~342–376 MB (~60% livre)** | **~572–646 MB (~31% livre)** |

- **Proteção de microSD + Anti-OOM:**
  - Desabilitar `dphys-swapfile` (remove swap em microSD) e ativar **ZRAM (`256 MB`, algoritmo `lz4`, `vm.swappiness=10`)** via `zram-tools` ou unit systemd leve.
  - Watchdog de `/dev/shm` no supervisor Python: se o uso ultrapassar `85%`, remove arquivos órfãos em `/dev/shm/fox_work/` com idade `> 120s` e grava temporariamente o próximo MP4 direto em `/var/lib/foxreplay/pendentes/ch_<n>/`.

#### 4. Estimativa de CPU e Banda de Rede no Pi 3 (4 Câmeras Ativas)
- **CPU (4× Cortex-A53 = 400%):**
  - 4× `ffmpeg` remux contínuo: ~12–20% de 1 núcleo (**3–5% de CPU global**).
  - Supervisor Python + GPIO + HTTP local: **2–4% de CPU global**.
  - Pico durante rajada (2 remux + 1 thumbnail keyframe-first): **25–40% de 1 núcleo por ~1–2s**. Temperatura esperada: 48–58 °C (longe do thermal throttle em 80 °C).
- **Rede Ingress (`eth0`):** 4 × `3,2 Mbps` = **`12,8 Mbps`** (máx. `16,8 Mbps` @ 4 Mbps) = **13–18%** da porta 100 Mbps do Pi 3B (ou **<6%** no Pi 3B+).
- **Rede Egress (`wlan0` / uplink):** Upload serializado (`MAX_CONCURRENT_UPLOADS = 1`). Clipe 30s @ 3 Mbps ≈ `11,5 MB` (~92 Mbits). Em link de 30–50 Mbps de upload: cada clipe sobe em ~2–3s; 4 botões simultâneos entregam o QR 1 em ~7s, QR 2 em ~10s, QR 3 em ~13s e QR 4 em ~16s — sem contenção de TCP ou queda de Wi-Fi.

---

### Pilar B — Arquitetura Multi-Câmera e Multi-Botão (`TotemSupervisor`)

#### 1. Escolha Arquitetural: Opção 1 (Processo Único Supervisor + Canais Isolados)
- **Decisão:** Adotar **processo único supervisor (`TotemSupervisor`) em `scripts/totem/totem_fox.py`** gerenciando `N` instâncias independentes de `CameraChannel` (de 1 a 4, extensível até 8) sob o mesmo serviço `foxreplay.service`.
- **Por que vence a Opção 2 (`foxreplay@.service`):**
  1. **Economia de ~100–140 MB de RAM:** Evita 4–5 runtimes Python + `requests.Session` + `gpiozero` duplicados nos 1 GB do Pi 3.
  2. **Coordenação nativa sem IPC:** `REMUX_SEMAPHORE(2)`, `UPLOAD_QUEUE` serializada (`MAX_CONCURRENT_UPLOADS = 1`), `KioskHTTPServer` unificado (`127.0.0.1:8080`) e leitura serial/GPIO compartilhada em memória.
  3. **Isolamento real de falhas:** Cada canal possui seu próprio subprocesso OS `ffmpeg` (`subprocess.Popen`), pasta `/dev/shm/fox_buffer/ch_<n>/`, watchdog com backoff exponencial, fila offline `/var/lib/foxreplay/pendentes/ch_<n>/`, lock/cooldown de 20s e boundary `try/except`. Se a câmera 2 cair, canais 1, 3 e 4 continuam gravando e publicando normalmente.
  4. **OTA sem race condition:** Preserva 100% do mecanismo `/api/totem/release` atual sem risco de 4 instâncias sobrescreverem `/opt/foxreplay/totem_fox.py` ao mesmo tempo.

#### 2. Mapeamento Seguro de 4 Pinos GPIO (Header 40 Pinos — Numeração BCM)
Evita pinos com funções críticas de barramento: I2C (`GPIO 2, 3`), UART (`GPIO 14, 15`), SPI0 (`GPIO 7–11`), 1-Wire (`GPIO 4`) e ID EEPROM (`GPIO 0, 1`).

| Canal | Quadra | Pino BCM | Pino Físico | Compatibilidade / Observação |
| :---: | :--- | :---: | :---: | :--- |
| **1** | Quadra 1 | **GPIO 17** | Pino 11 | **Idêntico ao `PINO_BOTAO_GPIO = 17` atual** (100% retrocompatível). |
| **2** | Quadra 2 | **GPIO 27** | Pino 13 | Livre, sem conflito de barramento. |
| **3** | Quadra 3 | **GPIO 22** | Pino 15 | Livre, sem conflito de barramento. |
| **4** | Quadra 4 | **GPIO 23** | Pino 16 | Livre, sem conflito de barramento. |
| *Reserva* | *Opcional* | *GPIO 24 / 25* | *Pino 18 / 22* | *Disponível para expansão futura.* |
| **GND** | Comum PC817 | `GND` | Pinos 6, 9, 14, 20 | Emissores dos 4 optoacopladores PC817 ligados ao GND do Pi. |

- **Proteção elétrica e debounce:**
  - Pull-up externo `10 kΩ` para `3.3V` + capacitor cerâmico `100 nF` para `GND` no coletor de cada PC817 (filtro RC contra ruído EMI em cabos longos de quadra).
  - Software: `Button(pin, pull_up=True, bounce_time=0.15)` + `lock_disparo` e cooldown de `20s` **independentes por canal**.
  - **Arduino USB Serial (contingência):** `FOX_BOTAO_PRESSIONADO` (sem sufixo) aciona Canal 1 (legado); `FOX_BOTAO_PRESSIONADO:<1..4>` aciona o canal correspondente.

---

### Pilar C — Modelagem de Dispositivos, Pareamento e Banco de Dados

- **Decisão:** Manter **1 registro em `public.dispositivos` por canal/quadra** (cada canal com seu próprio `token_autenticacao` / `token_hash`, `camera_url` e `quadra_id`) e adicionar **3 colunas opcionais de agrupamento físico** em `public.dispositivos` via `supabase/migrations/016_multi_camera_host_metadata.sql`:
  - `host_id VARCHAR(64)` — identificador determinístico do Raspberry Pi derivado de `/etc/machine-id` (hash SHA-256 truncado: `foxpi-<12 hex>`).
  - `canal_indice SMALLINT` — índice lógico do canal (`1..8`).
  - `gpio_pin SMALLINT` — pino BCM configurado (`2..27`).
- **Por que 1 dispositivo por canal é superior a canais filhos:**
  1. Reaproveita **100%** das rotas `/api/totem/{pair,heartbeat,upload-url,replays,release}`, `totemAuth.js`, `totem_logs`, `totem_commands`, `listar_status_totens_arena`, `/dashboard` e `/ativar` sem quebrar nenhuma arena de 1 câmera.
  2. Rate limits de `/api/totem/heartbeat`, `upload-url` e `replays` já são chaveados por `identificador: dispositivo.id`, escalando naturalmente para 4 canais.
  3. Telemetria, edição de `camera_url` e pausa por quadra permanecem 100% granulares.
  4. Comandos de host (`update_totem`, `reboot`, `restart_service`, `reconnect_wifi`) em ações em lote do NOC passam a deduplicar por `host_id` no backend (`src/app/api/admin/dispositivos/commands/route.js`) e são executados uma única vez no Edge.
- **Pareamento Zero-Touch sequencial:**
  - Canais já configurados iniciam captura e heartbeat imediatamente.
  - Se houver 1 ou mais canais sem `quadra_id` / `token_autenticacao`, o `TotemSupervisor` pareia **um canal pendente por vez** (na ordem `channel_index`), exibindo na TV `"Canal X de N (GPIO Y) — Código XXX-XXX"`, respeitando o rate limit por IP de `/api/totem/pair` (`40 req/min`).

---

### Pilar D — Interface Local (`scripts/totem/display.html`) Multi-Quadra

- **Contrato retrocompatível de `/dev/shm/totem_status.json`:**
  - Quando `multi_camera === false` (1 canal): preserva exatamente os campos legados (`modo`, `nome_quadra`, `id_replay`, `url_jogada`, `codigo`, `url_ativacao`, `url_arena`, `mensagem`).
  - Quando `multi_camera === true` (2–4 canais): publica `canais[]` (estado individual de cada canal), `replays_recentes[]` (lista dos replays ativos na janela de 90s com `expira_display_em`) e `pareamento_ativo` (se algum canal estiver aguardando ativação).
- **Comportamento visual sem atropelamento:**
  - **Standby Multi-Quadra:** exibe faixa/lista com status individual de cada quadra (`Online`, `Recortando...`, `Câmera Off`, `Pareando`) + QR Code do Feed da Arena. Falha na câmera 2 sinaliza apenas a Quadra 2 sem esconder as demais.
  - **1 Replay ativo:** card Hero em destaque com badge da quadra + QR Code + barra de 90s, acompanhado de strip discreto das demais quadras.
  - **2 a 4 Replays ativos simultaneamente (Multi-QR Split Grid):** grade adaptativa (2 colunas para 2 replays; 2×2 ou 3–4 colunas para 3–4 replays), cor de destaque fixa por canal (Âmbar, Esmeralda, Azul, Violeta), QR Code instanciado **apenas uma vez por `id_replay`** (zero flicker) e barra de contagem regressiva de 90s independente por card. Apertar o botão da Quadra 2 nunca apaga o QR Code recente da Quadra 1.

---

### Pilar E — Carga na Nuvem (`video-worker`, Fila `014` e R2)

- **Rate Limits (`/api/totem/*`):**
  - `heartbeat` (`15/min`), `upload-url` (`20/min`), `replays` (`20/min`), `release` (`10/min`): todos usam `identificador: dispositivo.id` → sem ajuste necessário para 4 canais.
  - `pair` (`10/min` POST, `40/min` GET por IP): protegido pelo pareamento sequencial no Edge.
- **Fila `video_jobs` (`014_fast_download_priority_queue.sql`) + `video-worker`:**
  - 4 uploads simultâneos de uma arena enfileiram 4 jobs `PRERENDER (priority=10)`. Se um atleta clicar em "Baixar Replay", `enqueueReplayExport` promove imediatamente aquele vídeo para `MANUAL (priority=100)`.
  - `ensureArenaBrandingVersion` já trata colisão `23505` para a mesma arena, e `video-worker/src/storage.js` já cacheia o overlay PNG de forma atômica.
  - **Tuning operacional recomendado:** configurar `WORKER_CONCURRENCY=2` em VPS com ≥4 vCPU (auto-ajusta `FFMPEG_THREADS=2`) e `AUTO_PRERENDER_MAX_PENDING=30` no ambiente do Next.js. Nenhuma alteração estrutural necessária no SQL da fila.

---

## 3. Regras Invariantes para Execução (`AGENTS.md`, `totem-deploy`, `supabase-migration`)

1. **Migrações SQL:** Nunca editar `001`..`015` nem `legacy/`. Criar apenas `supabase/migrations/016_multi_camera_host_metadata.sql` (100% idempotente) e atualizar `supabase/migrations/README.md`.
2. **Segurança e Sanitização:** Nunca logar ou retornar `token_autenticacao`, `pair_secret` ou credenciais RTSP (`rtsp://user:pass@`). Toda saída de `ffmpeg`, `ffprobe`, `journalctl` e telemetria deve passar por `sanitizar_segredos_log()`.
3. **Permissões no Edge:** Manter `/etc/foxreplay` (`700`), `config.json` e `totem.env` (`600`), `/opt/foxreplay/totem_fox.py` (`750`), `NoNewPrivileges=true` em `foxreplay.service` e `KioskHTTPHandler` restrito a `127.0.0.1:8080`.
4. **Offline-first no Kiosk:** Priorizar `/qrcode.min.js` local em `display.html`, mantendo fallback CDN com `integrity` SRI e `crossOrigin="anonymous"`.
5. **Verificação Obrigatória:**
   - Após editar `scripts/totem/totem_fox.py`: rodar `python3 -m py_compile scripts/totem/totem_fox.py` (ou `python -m py_compile scripts/totem/totem_fox.py` no Windows).
   - Após editar `src/`: rodar `npm run lint` e `npm run build`.

---

## 4. Matriz de Tarefas Atômicas

| ID | Bloco | Prioridade | Escopo | Arquivos | Dependências |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `TASK-01` | Banco SQL | `P0` | Colunas opcionais `host_id`, `canal_indice`, `gpio_pin` em `dispositivos` | `supabase/migrations/016_multi_camera_host_metadata.sql`, `supabase/migrations/README.md` | Nenhuma |
| `TASK-02` | Backend APIs | `P0` | Persistência de metadados de host no heartbeat, projeção no NOC e deduplicação de comandos de host em lote | `src/app/api/totem/heartbeat/route.js`, `src/app/api/admin/arenas/route.js`, `src/app/api/admin/dispositivos/commands/route.js` | `TASK-01` |
| `TASK-03` | Edge Core | `P0` | Config v2/v3, `host_id`, classe `CameraChannel`, probe AAC/sem áudio e captura RTSP 100% remux em `/dev/shm/fox_buffer/ch_<n>/` | `scripts/totem/totem_fox.py` | Nenhuma |
| `TASK-04` | Edge Pipeline | `P0` | Recorte zero-copy (`os.link` em `/dev/shm/fox_work/`), `REMUX_SEMAPHORE(2)`, thumbnail keyframe-first, upload serializado e fila offline por canal | `scripts/totem/totem_fox.py` | `TASK-03` |
| `TASK-05` | Edge Supervisor | `P0` | `TotemSupervisor`, 4 GPIOs (`17,27,22,23`) + Serial multi-canal, pareamento sequencial, heartbeats escalonados e comandos NOC host/canal (`v3.0.0`) | `scripts/totem/totem_fox.py` | `TASK-02`, `TASK-04` |
| `TASK-06` | Kiosk UI | `P1` | Contrato `totem_status.json` multi-quadra e layout Multi-QR Split Grid (sem atropelamento, barras 90s independentes) | `scripts/totem/display.html` | `TASK-05` |
| `TASK-07` | Provisionamento | `P1` | `install_totem.sh` (`--channels`, `--headless`, `/dev/shm` `fstab`, ZRAM, Chromium flags), `config.example.json` e `.ino` 4 botões | `scripts/totem/install_totem.sh`, `scripts/totem/config.example.json`, `scripts/totem/arduino_botao_fox/arduino_botao_fox.ino` | `TASK-05`, `TASK-06` |
| `TASK-08` | Hardening & NOC UI | `P2` | UFW multi-câmera (`192.168.4.137–140`), guia Hikvision e badge `host_id`/`Canal N` no NOC `/admin` | `docs/RASPBERRY_HARDENING.md`, `src/app/admin/page.jsx` | `TASK-02` |
| `TASK-09` | Cloud Tuning & QA | `P1` | Tuning `WORKER_CONCURRENCY=2` / `AUTO_PRERENDER_MAX_PENDING=30` e bateria de testes de verificação | `video-worker/Dockerfile` (ou `.env.example` / docs), roteiro QA | `TASK-01`..`TASK-08` |

---

## 5. Especificação Detalhada das Tarefas

### `TASK-01` — Migração SQL de Metadados de Host Multi-Câmera
- **Prioridade:** `P0` | **Dependências:** Nenhuma
- **Arquivos:**
  - Criar: `supabase/migrations/016_multi_camera_host_metadata.sql`
  - Modificar: `supabase/migrations/README.md`
- **Especificação técnica:**
  ```sql
  -- ==============================================================================
  -- FOX REPLAY — MIGRAÇÃO V16: METADADOS DE HOST MULTI-CÂMERA EM DISPOSITIVOS
  -- Idempotente: segura para reexecução sobre bancos com V15 aplicada.
  -- ==============================================================================

  ALTER TABLE public.dispositivos
      ADD COLUMN IF NOT EXISTS host_id VARCHAR(64);

  ALTER TABLE public.dispositivos
      ADD COLUMN IF NOT EXISTS canal_indice SMALLINT;

  ALTER TABLE public.dispositivos
      ADD COLUMN IF NOT EXISTS gpio_pin SMALLINT;

  DO $$
  BEGIN
      IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'chk_dispositivos_canal_indice'
            AND conrelid = 'public.dispositivos'::regclass
      ) THEN
          ALTER TABLE public.dispositivos
              ADD CONSTRAINT chk_dispositivos_canal_indice
              CHECK (canal_indice IS NULL OR (canal_indice >= 1 AND canal_indice <= 8));
      END IF;

      IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'chk_dispositivos_gpio_pin'
            AND conrelid = 'public.dispositivos'::regclass
      ) THEN
          ALTER TABLE public.dispositivos
              ADD CONSTRAINT chk_dispositivos_gpio_pin
              CHECK (gpio_pin IS NULL OR (gpio_pin >= 2 AND gpio_pin <= 27));
      END IF;
  END;
  $$;

  CREATE INDEX IF NOT EXISTS idx_dispositivos_host_id
      ON public.dispositivos(host_id)
      WHERE host_id IS NOT NULL;
  ```
  - Atualizar `supabase/migrations/README.md` listando o item `16. 016_multi_camera_host_metadata.sql`.
- **Critérios de aceite:**
  - Execução dupla da migração no SQL Editor do Supabase sem erros.
  - Nenhuma migração `001`..`015` foi alterada.

---

### `TASK-02` — APIs de Heartbeat, NOC Arenas e Deduplicação de Comandos de Host
- **Prioridade:** `P0` | **Dependências:** `TASK-01`
- **Arquivos:**
  - Modificar: `src/app/api/totem/heartbeat/route.js`
  - Modificar: `src/app/api/admin/arenas/route.js`
  - Modificar: `src/app/api/admin/dispositivos/commands/route.js`
- **Especificação técnica:**
  1. **`src/app/api/totem/heartbeat/route.js`:**
     - Aceitar campos opcionais no JSON:
       - `host_id`: string validada por `/^[a-zA-Z0-9_-]{4,64}$/`
       - `canal_indice`: inteiro `1 <= n <= 8`
       - `gpio_pin`: inteiro `2 <= n <= 27`
     - Incluir em `payloadUpdate` apenas quando válidos e manter fallback seguro para erro SQL `42703` (caso a migração `016` ainda não tenha sido aplicada), preservando retrocompatibilidade com totens v2.
  2. **`src/app/api/admin/arenas/route.js`:**
     - Incluir `host_id, canal_indice, gpio_pin` na query principal de `dispositivos` dentro de `GET /api/admin/arenas` (mantendo fallback `42703` existente) e retornar esses 3 campos em `sanitizarDispositivoNoc(disp)`.
  3. **`src/app/api/admin/dispositivos/commands/route.js`:**
     - Definir `const HOST_SCOPED_ACTIONS = new Set(['update_totem', 'reboot', 'restart_service', 'reconnect_wifi']);`.
     - No modo em lote (`scope`), ao montar `alvos`, selecionar também `host_id`. Se `HOST_SCOPED_ACTIONS.has(action)`, deduplicar `alvos` mantendo apenas **1 dispositivo representante por `host_id` não nulo** (preferindo o de menor `canal_indice` ou primeiro da lista), evitando disparar 4 reboots/OTAs simultâneos para o mesmo Raspberry Pi.
- **Critérios de aceite:**
  - `POST /api/totem/heartbeat` com e sem `host_id`/`canal_indice`/`gpio_pin` retorna HTTP `200`.
  - `POST /api/admin/dispositivos/commands` com `scope: 'arena'` e `action: 'update_totem'` em uma arena com 4 dispositivos compartilhando o mesmo `host_id` enfileira exatamente `1` comando.
  - `npm run lint` e `npm run build` passam sem erros.

---

### `TASK-03` — Config v2/v3, `host_id`, Classe `CameraChannel` e Captura 100% Remux
- **Prioridade:** `P0` | **Dependências:** Nenhuma
- **Arquivos:**
  - Modificar: `scripts/totem/totem_fox.py`
- **Especificação técnica:**
  1. **`host_id` determinístico:** Ler `/etc/machine-id` (fallback para `/proc/cpuinfo` Serial ou `uuid.getnode()`) e gerar `f"foxpi-{hashlib.sha256(raw).hexdigest()[:12]}"`. Nunca logar conteúdo bruto de `/etc/machine-id` ou serial.
  2. **Leitura/Escrita retrocompatível de `/etc/foxreplay/config.json`:**
     - Se existir `channels` (lista), carregar até 8 canais (`channel_index`, `gpio_pin`, `quadra_id`, `arena_id`, `nome_quadra`, `token_autenticacao`, `rtsp_url`, `accent_color`).
     - Se não existir `channels` (formato v2 legado), promover em memória para 1 canal (`channel_index=1, gpio_pin=17`) e preservar compatibilidade ao salvar.
     - Esquema alvo v3:
       ```json
       {
         "schema_version": 3,
         "host_id": "foxpi-a1b2c3d4e5f6",
         "channels": [
           {
             "channel_index": 1,
             "gpio_pin": 17,
             "quadra_id": "uuid-quadra-1",
             "arena_id": "uuid-arena",
             "nome_quadra": "Quadra 1",
             "token_autenticacao": "fox_tok_...",
             "rtsp_url": "rtsp://admin:SENHA@192.168.4.137:554/Streaming/Channels/101"
           }
         ]
       }
       ```
  3. **Classe `CameraChannel` isolada:**
     - Buffer em `BUFFER_DIR / f"ch_{channel_index}"` (`/dev/shm/fox_buffer/ch_1/`, etc.).
     - Antes de iniciar o buffer contínuo, rodar `ffprobe -v error -rtsp_transport tcp -select_streams a:0 -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 <rtsp_url>` (timeout 8s):
       - Se retornar `aac`: usar `["-c:v", "copy", "-c:a", "copy"]` (`self.audio_codec = "aac"`).
       - Caso contrário (sem áudio ou `pcm_mulaw`/`pcm_alaw`): usar `["-c:v", "copy", "-an"]` (`self.audio_codec = None`) e, se havia áudio não-AAC, registrar evento `warn` único no NOC orientando configurar a câmera para `AAC`.
     - Comando de captura contínua:
       ```python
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
       ```
     - Watchdog independente por canal (`watchdog_buffer_camera`): reinicia apenas o `ffmpeg` daquele canal com backoff `3s -> 6s -> 12s -> 24s -> 30s`.
- **Critérios de aceite:**
  - Nenhum comando de captura contínua contém `-c:a aac` ou qualquer encoder de vídeo/áudio.
  - `config.json` v2 legado carrega automaticamente como Canal 1 (`GPIO 17`).
  - `python3 -m py_compile scripts/totem/totem_fox.py` passa sem erros.

---

### `TASK-04` — Recorte Zero-Copy em RAM, Semáforo, Upload Serializado e Fila Offline por Canal
- **Prioridade:** `P0` | **Dependências:** `TASK-03`
- **Arquivos:**
  - Modificar: `scripts/totem/totem_fox.py`
- **Especificação técnica:**
  1. **Staging em RAM:** Alterar `GRAVACOES_DIR` padrão de `/tmp/fox_replays` para `/dev/shm/fox_work` (`FOX_GRAVACOES_DIR`). Criar subdiretório por canal (`GRAVACOES_DIR / f"ch_{channel_index}"`).
  2. **Watchdog de `/dev/shm`:** Antes de iniciar um recorte, verificar `shutil.disk_usage("/dev/shm")`. Se `used / total > 0.85`:
     - Purgar arquivos em `GRAVACOES_DIR` com `mtime` > 120s.
     - Se permanecer `> 0.85`, gravar o MP4 final direto na fila offline do canal (`/var/lib/foxreplay/pendentes/ch_<n>/`) para proteger o sistema contra OOM.
  3. **Recorte Zero-Copy + Semáforo (`REMUX_SEMAPHORE = threading.Semaphore(2)`):**
     - Aguardar janela pós-clique (`3.5s` + flush até `5.0s`, como no baseline).
     - Para segmentos fechados: criar hardlink (`os.link(seg, staging_seg)`) em `/dev/shm/fox_work/ch_<n>/` (custo `0 MB` em RAM; fallback `shutil.copy2` apenas se `GRAVACOES_DIR` estiver em filesystem diferente).
     - Para o segmento ativo em escrita: `shutil.copy2`.
     - Executar recorte dentro de `with supervisor.remux_semaphore:` usando:
       - `-f concat -safe 0 -i concat.txt -c copy`
       - Se `self.audio_codec == "aac"`: incluir `-bsf:a aac_adtstoasc`.
       - `-movflags +faststart`.
     - Gerar thumbnail usando `-skip_frame nokey` antes de `-ss 00:00:02` (decodifica apenas keyframes).
  4. **Fila Global de Upload Serializado (`MAX_CONCURRENT_UPLOADS = 1`):**
     - `queue.Queue` compartilhada no `TotemSupervisor` consumida por 1 thread dedicada (`_worker_upload`).
     - Ao concluir recorte + `_validar_mp4_bruto` + `_gerar_thumbnail`, o canal enfileira `(channel, caminho_final, caminho_thumb)` no `upload_queue`.
     - Em caso de sucesso: remove arquivos da RAM e notifica `supervisor.registrar_replay_pronto(channel, id_replay, url_jogada)`.
     - Em caso de falha de rede: move para `FILA_OFFLINE_DIR / f"ch_{channel.channel_index}"` (`/var/lib/foxreplay/pendentes/ch_<n>/`), aplicando teto global de `LIMITE_FILA_BYTES` (`2 GB`) entre todos os canais (FIFO por `mtime`).
     - A thread `processar_fila_offline` percorre todos os canais de forma serializada usando o token do respectivo canal e respeitando backoff/quarentena/401/403/429.
- **Critérios de aceite:**
  - Durante recorte normal, nenhuma escrita de MP4 ocorre no microSD (`/tmp` ou `/var/lib`).
  - 4 disparos simultâneos executam no máximo 2 FFmpegs de recorte em paralelo e 1 upload HTTP por vez.
  - `python3 -m py_compile scripts/totem/totem_fox.py` passa sem erros.

---

### `TASK-05` — `TotemSupervisor`, 4 GPIOs + Serial, Pareamento Sequencial e Comandos NOC
- **Prioridade:** `P0` | **Dependências:** `TASK-02`, `TASK-04`
- **Arquivos:**
  - Modificar: `scripts/totem/totem_fox.py`
- **Especificação técnica:**
  1. **Bump de versão:** `TOTEM_VERSION = "3.0.0"`.
  2. **Mapeamento GPIO:** `DEFAULT_GPIO_PINS = (17, 27, 22, 23)`.
     - Cada `CameraChannel` instancia `Button(channel.gpio_pin, pull_up=True, bounce_time=0.15)` se `TEM_GPIO` estiver disponível (atrás de `try/except`), chamando `channel.acionar_botao_lance()`.
     - Suporte a `FOX_MODO_SIMULACAO=1` via terminal interativo: `ENTER` aciona Canal 1; digitar `1`..`4` + `ENTER` aciona o canal correspondente.
     - Suporte Arduino USB Serial: `FOX_BOTAO_PRESSIONADO` aciona Canal 1; `FOX_BOTAO_PRESSIONADO:<n>` aciona o canal `n`.
  3. **Pareamento Sequencial Zero-Touch:**
     - Canais já vinculados iniciam captura RTSP e heartbeat imediatamente (não ficam bloqueados esperando pareamento de outros canais).
     - Thread dedicada `_loop_pareamento_sequencial()` itera sobre canais sem `quadra_id` ou `token_autenticacao`, solicita `POST /api/totem/pair`, atualiza `pareamento_ativo` no `status.json`, faz polling em `GET /api/totem/pair` a cada 3s até vincular, salva no `config.json` (permissão `0600`) e inicia o canal imediatamente.
  4. **Heartbeats Escalonados:**
     - Canal `i` envia heartbeat com offset inicial `(i - 1) * 5s` e intervalo de `20s`, incluindo `host_id`, `canal_indice` e `gpio_pin`.
     - Se `camera_url` recebida do NOC mudar para aquele canal, reinicia **apenas** o `ffmpeg` daquele canal.
  5. **Escopo de Comandos NOC:**
     - Comandos de canal (`test_camera`, `restart_camera`, `clear_offline_queue`): executam no contexto do canal alvo (e `status` / `diag_network` reportam o resumo de todos os canais + estado do `/dev/shm`!).
     - Comandos de host (`update_totem`, `reboot`, `restart_service`, `reconnect_wifi`): protegidos por `self.lock_comando_host` e cache de `cmd_id` já executado no processo para impedir execução duplicada.
- **Critérios de aceite:**
  - Parear Canal 2 não interrompe gravação nem heartbeat do Canal 1.
  - `test_camera` e `restart_camera` atuam no canal do token correspondente; `status` inclui status de todos os canais e uso de `/dev/shm`.
  - `python3 -m py_compile scripts/totem/totem_fox.py` passa sem erros.

---

### `TASK-06` — TV Kiosk Multi-Quadra (`scripts/totem/display.html`)
- **Prioridade:** `P1` | **Dependências:** `TASK-05`
- **Arquivos:**
  - Modificar: `scripts/totem/display.html`
- **Especificação técnica:**
  1. **Schema de `/dev/shm/totem_status.json` emitido pelo `TotemSupervisor`:**
     ```json
     {
       "multi_camera": true,
       "modo": "multi_replay",
       "nome_quadra": "Arena Fox (4 Quadras)",
       "url_arena": "https://www.foxreplay.com.br/arena/<uuid>",
       "pareamento_ativo": null,
       "canais": [
         {
           "channel_index": 1,
           "nome_quadra": "Quadra 1",
           "estado": "pronto",
           "camera_online": true,
           "mensagem": "Pronta para gravar"
         }
       ],
       "replays_recentes": [
         {
           "channel_index": 2,
           "nome_quadra": "Quadra 2",
           "id_replay": "uuid-replay",
           "url_jogada": "https://www.foxreplay.com.br/jogada?id=uuid-replay",
           "criado_em_ms": 1734190000000,
           "expira_display_em_ms": 1734190090000
         }
       ],
       "atualizado_em": 1734190005000
     }
     ```
     - Para totens de 1 câmera (`len(channels) == 1`), manter `multi_camera: false` e o payload legado idêntico ao atual.
  2. **Renderização em `display.html`:**
     - Manter layout atual intacto quando `status.multi_camera !== true`.
     - Quando `status.multi_camera === true`:
       - **Strip de status dos canais** no rodapé/topo mostrando estado em tempo real de cada quadra (cor por canal: `#f59e0b`, `#10b981`, `#3b82f6`, `#a855f7`).
       - **Pareamento ativo:** se `status.pareamento_ativo` existir e não houver replays ativos na janela de 90s, exibir card de ativação indicando `"Canal X de N (GPIO Y)"` + código de 6 dígitos + QR de ativação.
       - **Multi-QR Split Grid:** para `replays_recentes.length >= 1` (filtrando `expira_display_em_ms > Date.now()`):
         - `1` replay: layout Hero (igual ao `painel-replay` atual, com badge colorido da quadra).
         - `2` replays: grid `2` colunas lado a lado.
         - `3` ou `4` replays: grid `2x2` (ou 4 colunas em 1080p) compacto com QR Code `160px–180px`, nome da quadra em destaque e barra de regressão independente baseada no restante até `expira_display_em_ms`.
       - **Zero flicker:** manter `Map` em memória (`qrsRenderizados`) mapeando `cardId -> id_replay`; só chamar `new QRCode(...)` quando o `id_replay` mudar.
       - Preservar `/qrcode.min.js` local + fallback CDN com `integrity` SRI e polling sequencial (`setTimeout` no `finally`).
- **Critérios de aceite:**
  - Totem 1-câmera (`multi_camera: false`) renderiza exatamente como antes.
  - Acionar Quadra 1 e Quadra 2 com 5s de diferença exibe ambos os QR Codes simultaneamente com suas respectivas barras de 90s sem um sobrescrever o outro.

---

### `TASK-07` — Instalador (`install_totem.sh`), Config Exemplo e Arduino 4 Botões
- **Prioridade:** `P1` | **Dependências:** `TASK-05`, `TASK-06`
- **Arquivos:**
  - Modificar: `scripts/totem/install_totem.sh`
  - Modificar: `scripts/totem/config.example.json`
  - Modificar: `scripts/totem/arduino_botao_fox/arduino_botao_fox.ino`
- **Especificação técnica:**
  1. **`scripts/totem/install_totem.sh`:**
     - Suportar flags/variáveis opcionais retrocompatíveis: `FOX_CHANNELS` (padrão `1`, aceita `1..4`) e `FOX_HEADLESS` (padrão `0`; se `1`, não cria autostart do Chromium Kiosk e ajusta `gpu_mem=16` em `/boot/firmware/config.txt` ou `/boot/config.txt`).
     - Criar pastas `/dev/shm/fox_buffer`, `/dev/shm/fox_work`, `/var/lib/foxreplay/pendentes` com permissões `750` (sem `chmod 777`) e atualizar `ExecStartPre` em `foxreplay.service`.
     - Configurar `tmpfs /dev/shm tmpfs defaults,noatime,nosuid,nodev,size=280M 0 0` (ou `320M` se `FOX_HEADLESS=1`) de forma idempotente em `/etc/fstab` e remount imediato.
     - Desativar `dphys-swapfile` (quando presente) e instalar/configurar `zram-tools` (`256 MB`, `lz4`, `vm.swappiness=10`) para proteger o microSD.
     - Em `foxreplay.service`, definir `KillMode=control-group` e `TimeoutStopSec=10` (garante encerramento limpo de todos os subprocessos `ffmpeg` em `systemctl restart`).
     - No autostart do Chromium Kiosk (quando `FOX_HEADLESS=0`), adicionar flags de baixo consumo de RAM: `--disable-dev-shm-usage --disable-gpu-compositing --process-per-site --renderer-process-limit=1 --disk-cache-size=1`.
  2. **`scripts/totem/config.example.json`:**
     - Documentar exemplo v3 multi-câmera (`schema_version: 3`, array `channels` com 2–4 entradas e pinos `17, 27, 22, 23` + IPs `192.168.4.137–140`).
  3. **`scripts/totem/arduino_botao_fox/arduino_botao_fox.ino`:**
     - Manter pino `D2` enviando `FOX_BOTAO_PRESSIONADO` (100% compatível com single-camera) e adicionar suporte opcional aos pinos `D3, D4, D5` enviando `FOX_BOTAO_PRESSIONADO:2`, `:3`, `:4` com debounce e cooldown independentes por pino.
- **Critérios de aceite:**
  - `bash -n scripts/totem/install_totem.sh` passa sem erros de sintaxe.
  - Execução padrão sem flags mantém comportamento single-camera compatível.

---

### `TASK-08` — Hardening de Rede (`RASPBERRY_HARDENING.md`) e Badge Multi-Canal no NOC (`/admin`)
- **Prioridade:** `P2` | **Dependências:** `TASK-02`
- **Arquivos:**
  - Modificar: `docs/RASPBERRY_HARDENING.md`
  - Modificar: `src/app/admin/page.jsx`
- **Especificação técnica:**
  1. **`docs/RASPBERRY_HARDENING.md`:**
     - Atualizar regras UFW de saída em `eth0` para suportar switch PoE com até 4 câmeras (`192.168.4.137` a `192.168.4.140`, ou `192.168.4.0/24` portas `554`/`8554` TCP).
     - Adicionar seção com o checklist exato de configuração da Hikvision `DS-2CD1023G2-LIUF` (H.264 sem H.264+, 1080p@30fps, CBR `3072 kbps`, GOP `30`, áudio `AAC` ou desligado).
  2. **`src/app/admin/page.jsx`:**
     - Exibir badge discreto ao lado do dispositivo na listagem da arena quando `disp.host_id` e `disp.canal_indice` estiverem presentes (ex.: `Canal 2 • GPIO 27 • foxpi-a1b2c3`), facilitando ao suporte identificar quais quadras dividem o mesmo Raspberry Pi.
- **Critérios de aceite:**
  - `npm run lint` e `npm run build` passam sem erros.
  - Dispositivos sem `host_id` continuam renderizando normalmente sem badges quebrados.

---

### `TASK-09` — Tuning Nuvem (`video-worker`) e Roteiro de Validação Ponta-a-Ponta
- **Prioridade:** `P1` | **Dependências:** `TASK-01`..`TASK-08`
- **Arquivos:**
  - Modificar: `video-worker/docker-compose.yml` (ou documentar env vars recomendadas em `video-worker/.env.example` se aplicável)
- **Especificação técnica:**
  1. Documentar/configurar variáveis recomendadas para operação multi-câmera em nuvem:
     - `video-worker`: `WORKER_CONCURRENCY=2` (em VPS ≥4 vCPU), `POLL_INTERVAL_MS=500`, `FFMPEG_PRESET=superfast`, `FFMPEG_CRF=23`.
     - Web App (`Next.js`): `AUTO_PRERENDER_MAX_PENDING=30`.
  2. **Bateria de Validação Obrigatória após implementação:**
     - `python3 -m py_compile scripts/totem/totem_fox.py`
     - `bash -n scripts/totem/install_totem.sh`
     - `npm run lint` e `npm run build`
     - Teste simulado no Pi 3 (4 streams RTSP 1080p@30fps 3 Mbps CBR):
       - Confirmar via `ps aux | grep ffmpeg` que nenhum processo usa encoder de vídeo/áudio (`libx264` / `aac`).
       - Confirmar via `df -h /dev/shm` após 10 min e após rajada de 4 botões simultâneos que uso permanece `<= 160 MB` e nenhuma escrita descartável ocorre no microSD.
       - Confirmar via `free -h` que memória disponível não cai abaixo de 200 MB em modo Kiosk (ou 500 MB em Headless).
       - Desconectar câmera 2 (cabo/RTSP) e confirmar que câmeras 1, 3 e 4 continuam gravando e publicando replays normalmente.
- **Critérios de aceite:**
  - Todos os checks de sintaxe, lint, build e teste de rajada passam com 0 erros e 0 OOM kills (`dmesg | grep -i oom` vazio).
