# Fox Replay — Auditoria Completa de Arquitetura & AppSec

- **Data:** 2026-12-16
- **Escopo:** Auditoria **somente leitura** em todo o repositório (`scripts/totem/`, `supabase/migrations/`, `src/`, `video-worker/`, configurações de build/infra)
- **Branch / Commit Auditado:** `main` (`40a172d` — pós-Auditoria V1 `e4c3d17`, pós-Auditoria V2 `TASK-01`..`TASK-12`, pós-OTA sem Git, pós-Fast Download e pós-Multi-Câmera Pi3)
- **Observação sobre `SECURITY_AUDIT.md`:** O arquivo `SECURITY_AUDIT.md` original não está mais presente no workspace (conforme registrado em `docs/AUDIT_V2_PLAN.md:14`). O estado real dos 5 itens parciais (`AUD-04`, `AUD-05`, `AUD-07`, `AUD-10` e `AUD-14`) foi auditado diretamente contra o código vigente em `src/`, `supabase/migrations/001`–`016`, `scripts/totem/` e `video-worker/`.

---

## 1. Tabela Resumo por Severidade

### Visão Quantitativa

| Severidade | Edge / Raspberry Pi | Backend / Infra / Worker | Frontend Next.js | Total |
| :--- | :---: | :---: | :---: | :---: |
| **`CRÍTICO`** | 3 (`EDGE-01`..`03`) | 1 (`BACK-01`) | 1 (`FRONT-01`) | **5** |
| **`ALTO`** | 5 (`EDGE-04`..`08`) | 6 (`BACK-02`..`07`) | 6 (`FRONT-02`..`07`) | **17** |
| **`MÉDIO`** | 4 (`EDGE-09`..`12`) | 7 (`BACK-08`..`14`) | 5 (`FRONT-08`..`12`) | **16** |
| **`MELHORIA`** | 1 (`EDGE-13`) | 1 (`BACK-15`) | 1 (`FRONT-13`) | **3** |
| **Total** | **13** | **15** | **13** | **41** |

### Índice Consolidado de Achados

| ID | Severidade | Frente | Título Resumido | Arquivo Principal e Linhas | Ref. V1 |
| :--- | :---: | :--- | :--- | :--- | :---: |
| `EDGE-01` | `CRÍTICO` | Edge / Pi | Corrupção/salto temporal de vídeo por hardlink (`os.link`) sobre `segment_wrap` (`O_TRUNC` no mesmo inode) | `scripts/totem/totem_fox.py:507-510, 1909-1963` | — |
| `EDGE-02` | `CRÍTICO` | Edge / Pi | Race condition na fila offline: `processar_fila_offline` lê `.mp4` em escrita/cópia ou ainda na `upload_queue` | `scripts/totem/totem_fox.py:1729-1739, 1898-1996, 2040-2111` | — |
| `EDGE-03` | `CRÍTICO` | Edge / Pi | OTA Update sem rollback automático pós-crash, sem assinatura criptográfica e sem `fsync()` | `scripts/totem/totem_fox.py:1246-1367`; `src/lib/totemRelease.js:1-81` | — |
| `BACK-01` | `CRÍTICO` | Backend / R2 | Bucket R2 público único (`R2_PUBLIC_URL`) com chaves previsíveis expõe vídeos brutos (`raw/`) e `exports/` | `src/app/api/totem/upload-url/route.js:89-97`; `src/lib/exportQueue.js:307` | `AUD-07` |
| `FRONT-01` | `CRÍTICO` | Frontend | Download "Salvar na Galeria" falha no iOS Safari (não salva em Fotos, bloqueio pós-polling e JSON cru em erro HTTP) | `src/app/jogada/page.jsx:364-372, 459-468, 515-562` | — |
| `EDGE-04` | `ALTO` | Edge / Pi | Watchdog da câmera morre permanentemente se o canal for pareado antes da `rtsp_url` ser configurada | `scripts/totem/totem_fox.py:539-547, 598, 1040-1050` | — |
| `EDGE-05` | `ALTO` | Edge / Pi | Watchdog de `/dev/shm` apaga vídeos legítimos na `upload_queue` + perda em RAM volátil em queda/restart | `scripts/totem/totem_fox.py:681, 1365-1366, 1606-1637` | — |
| `EDGE-06` | `ALTO` | Edge / Pi | Processos FFmpeg zumbis (`kill()` sem `wait()`) e pressão severa de RAM/OOM no Pi 3B+ (4 câmeras + Kiosk) | `scripts/totem/totem_fox.py:78, 524-537`; `scripts/totem/install_totem.sh:65-69, 245-271` | — |
| `EDGE-07` | `ALTO` | Edge / Pi | Risco de lotação/corrupção do SD: `quarentena/` sem teto, `journald` sem limite e `config.json` sem `fsync()` | `scripts/totem/totem_fox.py:811-819, 1508-1531, 1700-1728`; `install_totem.sh:217-239` | — |
| `EDGE-08` | `ALTO` | Edge / Kiosk | Kiosk sem restart automático do Chromium, `unclutter`/DPMS ausentes e bug de cache no fallback CDN do QR Code | `scripts/totem/install_totem.sh:76, 245-254`; `scripts/totem/display.html:8, 597-637, 967-969` | — |
| `BACK-02` | `ALTO` | Backend / R2 | `video_size_bytes` opcional no `upload-url` permite upload multi-GB órfão no R2 + sem limpeza em `422` + sem magic bytes | `src/lib/uploadLimits.js:35-38`; `src/app/api/totem/upload-url/route.js:54-87` | `AUD-04` |
| `BACK-03` | `ALTO` | Backend / RLS | Políticas RLS `SELECT USING (true)` para `anon` em `replay_exports` e `arena_branding_versions` vazam chaves R2 e erros FFmpeg | `supabase/migrations/006_both_on_demand.sql:25-29, 89-93` | `AUD-07` |
| `BACK-04` | `ALTO` | Backend / AuthZ | Bypass da pausa de arena (`arenas.ativa = false`) nas rotas públicas de `playback`, `export` e `download` | `src/app/api/replays/[replayId]/{playback,export,download}/route.js` | `AUD-07` |
| `BACK-05` | `ALTO` | Backend / Upstash | Rate limit aplicado APÓS autenticação permite amplificação de queries SQL e chamadas GoTrue sem limite | `src/app/api/totem/*/route.js`; `src/app/api/admin/*/route.js`; `src/lib/totemAuth.js:67-97` | `AUD-05` |
| `BACK-06` | `ALTO` | Video Worker | FFmpeg sem `-protocol_whitelist file`/limites de duração-resolução + loop infinito de re-claim em jobs venenosos (`014`) | `video-worker/src/{processor.js:59-125, validator.js:10-81}`; `014_fast_download_priority_queue.sql:49-79` | — |
| `BACK-07` | `ALTO` | Backend / LGPD | Falha silenciosa na exclusão de arquivos R2/Storage em remoção LGPD (`DELETE /api/replays/[id]`) e `/api/cron/expurgo` | `src/app/api/replays/[replayId]/route.js:171-187`; `src/lib/mediaCleanup.js:30-48` | — |
| `FRONT-02` | `ALTO` | Frontend | Fullscreen simulado fica ATRÁS do `<header>` no iOS Safari (stacking context) e AVPlayer nativo descarta overlays | `src/app/jogada/page.jsx:72-123, 676, 693, 734-834`; `src/app/globals.css:32-40` | — |
| `FRONT-03` | `ALTO` | Frontend | Inconsistência entre promessa comercial de patrocinadores no Dashboard, preview `/jogada` e vídeo exportado | `src/app/dashboard/components/ArenaSponsorsCard.jsx:28-30, 106-182`; `src/app/jogada/page.jsx:655, 781-832`; `src/lib/brandingService.js:57` | — |
| `FRONT-04` | `ALTO` | Frontend | Bugs no polling de exportação em 4G: loop paralelo ao minimizar aba, reset de timeout, clique duplo e crash em erro HTML | `src/app/jogada/page.jsx:380-499, 515-562` | — |
| `FRONT-05` | `ALTO` | Frontend | Erros de rede silenciados em `/arena/[arenaId]` exibem falsamente "Nenhum lance gravado" + sem `AbortController` + spinner preso | `src/app/arena/[arenaId]/ArenaClient.jsx:297-473`; `ArenaReplaysGrid.jsx:39, 62-124` | — |
| `FRONT-06` | `ALTO` | Frontend | `sanitizarRedirect()` vulnerável a bypass com caracteres de controle (`/\t/evil.com`) + cadastro em `/entrar` sem checagem de papel | `src/lib/auth.js:21-28`; `src/app/entrar/page.jsx:86-92, 201`; `src/app/login/page.jsx:7-14` | — |
| `FRONT-07` | `ALTO` | Frontend | Crash client-side em `<Image>` sem `validarUrlHttp`, "URL externa" quebrada por CSP/allowlist e over-fetching RSC em `/arena` | `src/app/jogada/page.jsx:702, 798, 953`; `src/components/ImageUploadField.jsx:148-166`; `src/app/arena/[arenaId]/page.jsx:50, 57` | `AUD-14` |
| `EDGE-09` | `MÉDIO` | Edge / Pi | Credenciais RTSP expostas em `/proc/<pid>/cmdline` (argv do `ffmpeg`/`ffprobe`) e `print()` de exceção sem sanitização | `scripts/totem/totem_fox.py:447, 504, 611, 1210, 1446, 1999` | `AUD-10` |
| `EDGE-10` | `MÉDIO` | Edge / Pi | Detecção cega da porta serial do Arduino (`portas_encontradas[0]`) e fallback indevido de canal inexistente para Canal 1 | `scripts/totem/totem_fox.py:2171-2212` | — |
| `EDGE-11` | `MÉDIO` | Edge / Pi | `requests.Session` compartilhada entre threads, quarentena precipitada em HTTP 400/422 e objetos órfãos no R2 | `scripts/totem/totem_fox.py:669, 1759-1838, 2093-2111` | — |
| `EDGE-12` | `MÉDIO` | Edge / Kiosk | Atropelamento do QR Code em single-camera (4G lento) e sensibilidade a saltos NTP (Pi sem RTC) no Multi-QR | `scripts/totem/totem_fox.py:883-922, 1995`; `scripts/totem/display.html:698-701, 940-956` | — |
| `BACK-08` | `MÉDIO` | Backend / Upstash | Fallback em memória fail-open em serverless, `X-Real-IP` spoofável fora da Vercel e falta de limite por e-mail em `forgot-password` | `src/lib/rateLimit.js:50-79, 148-199, 221-226`; `src/app/api/auth/forgot-password/route.js:15-26` | `AUD-05` |
| `BACK-09` | `MÉDIO` | Backend / NOC | Spoofing de `host_id` no heartbeat (`016` multi-câmera) permite supressão/sequestro cross-arena de comandos em lote | `src/app/api/totem/heartbeat/route.js:71-72, 119-127`; `src/app/api/admin/dispositivos/commands/route.js:199-230` | `AUD-10` |
| `BACK-10` | `MÉDIO` | Backend / Auth | Legado `token_autenticacao` em texto claro ativo, TOCTOU em `GET /api/totem/pair`, segredos em `pareamentos` e bug `mascararUrlRtsp` (`@`) | `011_security_lote3_device_tokens.sql:14, 128`; `src/lib/totemAuth.js:81-109`; `src/app/api/totem/pair/route.js:113-157`; `src/lib/validators.js:6` | `AUD-10` |
| `BACK-11` | `MÉDIO` | Backend / Infra | CSP com `'unsafe-inline'` em `script-src`, wildcards amplos (`*.supabase.co`/`*.r2.dev`), falta `Cache-Control: no-store` e `semver` ReDoS | `next.config.mjs:20-58, 71-107`; `package-lock.json` (`npm audit`) | `AUD-14` |
| `BACK-12` | `MÉDIO` | Backend / R2 | Download assinado herda `Cache-Control: public, max-age=432000, immutable`, TTL de 30min no bruto e redirect legado sem allowlist | `src/lib/r2Storage.js:127-154`; `video-worker/src/storage.js:190`; `src/app/api/replays/[replayId]/download/route.js:85-128` | — |
| `BACK-13` | `MÉDIO` | Backend / Worker | Pixel-flood OOM via `sharp` sem `limitInputPixels`, escrita não-atômica em cache do worker e `http:` aceito na allowlist SSRF | `src/lib/brandingService.js:65, 81, 185-199`; `video-worker/src/branding.js:38, 54, 190, 208-222` | — |
| `BACK-14` | `MÉDIO` | Backend / DB | Race condition no claim de `totem_commands`, bloat de `totem_logs` e abuso de `favoritos` contra expurgo de 5 dias | `src/app/api/totem/heartbeat/route.js:189-194, 223-244`; `002_security_scalability.sql:273-277` | — |
| `FRONT-08` | `MÉDIO` | Frontend | Ausência de `onWaiting`/`onStalled`, perda de `currentTime` na renovação de URL assinada e erro inicial sem botão "Tentar Novamente" | `src/app/jogada/page.jsx:286-346, 623-639, 745-779` | — |
| `FRONT-09` | `MÉDIO` | Frontend | Content spoofing via `?error_description=` em `/redefinir-senha`, `token_hash` mantido na URL e exposição de erros crus | `src/app/redefinir-senha/page.jsx:14-17, 119-123`; `src/app/entrar/page.jsx:206-207`; `src/components/ImageUploadField.jsx:74-78` | — |
| `FRONT-10` | `MÉDIO` | Frontend | Exposição desnecessária de `video_url` no Dashboard, `usuario_id` em `GET /api/replays/[id]` e resíduo `token_autenticacao` no NOC | `src/app/dashboard/page.jsx:515, 526, 758`; `src/app/api/replays/[replayId]/route.js:39, 108`; `NocLogsModal.jsx:190` | — |
| `FRONT-11` | `MÉDIO` | Frontend | Race conditions e erros silenciados na Moderação/Métricas do `/dashboard` + polling duplicado em `NocLogsModal`/`NocFleetModal` | `src/app/dashboard/page.jsx:164-202, 486-565`; `NocLogsModal.jsx:51-139`; `NocFleetModal.jsx:42-123` | — |
| `FRONT-12` | `MÉDIO` | Frontend | `AppHeader` duplica query de papel no `INITIAL_SESSION` (e lê `session?.user`) + `alternarFavorito` sem trava de concorrência | `src/components/AppHeader.jsx:69-80`; `src/app/jogada/page.jsx:166-220` | — |
| `EDGE-13` | `MELHORIA` | Edge / NOC | Deduplicação de `HOST_SCOPED_ACTIONS` por `cmd_id` não evita duplicação entre canais irmãos do mesmo Pi | `scripts/totem/totem_fox.py:88, 1368-1382`; `src/app/api/totem/heartbeat/route.js:220-244` | — |
| `BACK-15` | `MELHORIA` | Video Worker | Hardening operacional de container (`npm ci`, `cap_drop`, `mem_limit`/`pids_limit`, `/health` fail-open, órfãos em `/tmp` e `maxBuffer`) | `video-worker/Dockerfile:10`; `docker-compose.yml:1-20`; `video-worker/src/index.js:51-52, 169-179` | `AUD-14` |
| `FRONT-13` | `MELHORIA` | Frontend | `ReplayThumbnail` sem retry pós-4G, ausência de `error.jsx`, `localStorage` sem validação e monkey-patch de `history.pushState` | `src/components/ReplayThumbnail.jsx:15-30`; `src/app/perfil/page.jsx:154-155, 520`; `src/components/NavigationProgress.jsx:97-113` | — |

---

## 2. Status Atual dos 5 Itens Parciais (`AUD-04`, `AUD-05`, `AUD-07`, `AUD-10`, `AUD-14`)

| Item V1 | Status Atual | O que JÁ foi mitigado no código | O que FALTA / Brecha Residual | Achados Relacionados |
| :--- | :---: | :--- | :--- | :--- |
| **`AUD-04`**<br>Uploads / Limites / Storage | **PARCIAL** | Limites centralizados (`uploadLimits.js`), bucket Supabase `replays` limitado a 100 MB + MIME (`009`), `ContentLength` assinado no R2 *quando informado*, validação `HEAD` em `/api/totem/replays` e teto de stream 100 MB no `video-worker`. | 1) `video_size_bytes` é opcional → URL PUT assinada sem `Content-Length` aceita até **5 GB/request**.<br>2) Rejeições `422` em `/api/totem/replays` não apagam o objeto do R2 (órfão eterno sem lifecycle em `raw/`).<br>3) Sem validação de magic bytes (apenas header `Content-Type`). | `BACK-02`, `BACK-06` |
| **`AUD-05`**<br>Rate Limiting Upstash | **PARCIAL** | Script Lua atômico no Upstash (`rateLimit.js`), `x-vercel-forwarded-for` na Vercel e cobertura em `/api/totem/*`, `/api/admin/*`, `/api/auth/*`, `/api/replays/*` e `/api/cache/*`. | 1) **Ordem invertida**: Auth executa *antes* do rate limit em todas as rotas autenticadas (amplificação SQL/GoTrue sem credencial).<br>2) Fallback silencioso em memória (`Map`) em ambiente serverless (fail-open).<br>3) `X-Real-IP` antes de `X-Forwarded-For` fora da Vercel + bucket global `ip:unknown`.<br>4) `/api/auth/forgot-password` sem rate limit por e-mail; `/api/cron/expurgo` e RPC `vincular_totem_por_codigo` sem rate limit. | `BACK-05`, `BACK-08` |
| **`AUD-07`**<br>RLS / Views / Mídia Privada | **PARCIAL** | Views `public_arenas`/`public_replays` (`010`), `REVOKE SELECT` de `anon` nas tabelas base `arenas`/`replays`, bucket Supabase `replays` privado e 0 usos de `raw_key`/`raw_video_url` no client. | 1) **Bucket R2 público único (`R2_PUBLIC_URL`)** com mesmo `baseNome` entre thumbnail pública e `raw/*.mp4` + `exports/` determinístico anula a privacidade.<br>2) `replay_exports` e `arena_branding_versions` com `SELECT USING (true)` para `anon` (`006`).<br>3) Rotas `playback`/`export`/`download` ignoram `arenas.ativa = false`.<br>4) Views `public_arenas`/`public_replays` sem `security_barrier` e `public_replays` sem filtro `status = 'ready'`. | `BACK-01`, `BACK-03`, `BACK-04` |
| **`AUD-10`**<br>Tokens / Segredos / RTSP | **PARCIAL** | Migração `011` (`token_hash` SHA-256 + `token_sufixo`), `timingSafeEqual` em `totemAuth.js`, rotação 256 bits (`rotate-token`), sanitização básica de RTSP em logs/NOC e `0o600` atômico em `config.json`. | 1) Coluna e fallback `token_autenticacao` em texto claro ainda ativos (`011`, `totemAuth.js`).<br>2) TOCTOU em `GET /api/totem/pair` + `pair_secret`/`token_gerado`/`camera_url` em texto claro em `pareamentos` por até 25h.<br>3) `mascararUrlRtsp` vaza parte da senha quando contém `@`.<br>4) RTSP em `/proc/<pid>/cmdline` no Pi e `host_id` autodeclarado cross-arena (`016`).<br>5) Ausência de `Cache-Control: no-store` em respostas com segredos. | `BACK-10`, `BACK-09`, `EDGE-09` |
| **`AUD-14`**<br>CSP / Headers / Hardening / Deps | **PARCIAL** | CSP base, HSTS com `preload`, `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy`, `getUser()` em 100% do server, `video-worker` não-root (`USER node`) em `127.0.0.1` e `0` vulns no `video-worker`. | 1) CSP mantém `'unsafe-inline'` em `script-src`/`style-src` em produção.<br>2) Wildcards `*.supabase.co`, `*.r2.dev`, `*.r2.cloudflarestorage.com` em CSP e `remotePatterns`.<br>3) Faltam `COOP`/`CORP` e `Cache-Control: no-store` nas APIs.<br>4) 1 vulnerabilidade `moderate` (`semver` ReDoS) no `npm audit` do Web App.<br>5) `video-worker` sem `npm ci`, sem `cap_drop`/limites no `docker-compose.yml` e `/health` fail-open. | `BACK-11`, `BACK-15`, `FRONT-07` |

---

## 3. Achados Detalhados — Severidade `CRÍTICO`

### `EDGE-01` — `CRÍTICO` — Corrupção/salto temporal de vídeo por hardlink (`os.link`) sobre buffer circular `segment_wrap` (`O_TRUNC` no mesmo inode)
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:507-510`, `1909-1925`, `1938-1963`.
- **Evidência Técnica:**
  - A captura contínua roda FFmpeg com `-f segment -segment_format mpegts -segment_time 2 -segment_wrap 20` sobre `seg_%02d.ts` (`linhas 507-510`). Ao completar o ciclo (`wrap`), o muxer `segment` reabre o arquivo reciclado com `O_WRONLY | O_CREAT | O_TRUNC`, truncando e sobrescrevendo o **mesmo inode in-place**.
  - Em `processar_e_enfileirar_lance()`, o daemon seleciona 15 segmentos fechados + 1 ativo (16 de 20 = margem de apenas ~4 segmentos / **~8 segundos**) e cria hardlinks (`os.link(str(seg), str(staging_seg))`, `linha 1920`) **antes** de adquirir `with self.remux_semaphore:` (`linha 1938`).
  - Se o canal esperar no semáforo (ex.: 3–4 quadras acionando em rajada enquanto 2 remuxes + `ffprobe` + thumbnail seguram o semáforo por 6–15s no Pi 3B+) ou o concat ultrapassar ~8s, o FFmpeg contínuo dá a volta e sobrescreve os inodes apontados pelos hardlinks enquanto estão sendo lidos. Além disso, `sorted(buffer_canal.glob("seg_*.ts"), key=os.path.getmtime)` (`linha 1909`) não sincroniza com `_limpar_segmentos_antigos()` (`linha 497`), gerando TOCTOU (`FileNotFoundError`) se o watchdog reiniciar o FFmpeg durante a cópia.
- **Impacto Real em Quadra:** Em horários de pico (múltiplas quadras apertando o botão quase juntas), replays são gravados corrompidos, com frames de ~40s no futuro injetados no início do vídeo, travamentos de PTS/DTS ou falha completa no recorte.
- **Sugestão Objetiva de Correção:**
  1. Remover `-segment_wrap 20` e usar nomes sequenciais crescentes (`seg_%08d.ts`), fazendo o watchdog executar `unlink()` dos arquivos além dos últimos 22–25 segmentos. Como `unlink()` remove apenas a entrada de diretório e o FFmpeg cria um **novo inode** por segmento, `os.link()` torna-se genuinamente zero-copy e imune a `O_TRUNC`.
  2. Proteger cada iteração do loop de `getmtime`/`os.link` com tratamento específico de `FileNotFoundError`.

---

### `EDGE-02` — `CRÍTICO` — Race condition na fila offline: `processar_fila_offline` lê `.mp4` em escrita/cópia ou ainda na `upload_queue`
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:1729-1739`, `1898-1904`, `1954-1996`, `2040-2046`, `2069-2111`.
- **Evidência Técnica:**
  - **Cenário A (`fallback_disco = True`):** Quando `/dev/shm > 85%`, a `linha 1899` define `destino_dir = channel.offline_dir` (`/var/lib/foxreplay/pendentes/ch_<n>`). O FFmpeg grava `lance_ch<n>_<ts>.mp4` diretamente em `channel.offline_dir` já com extensão `.mp4` (`linhas 1903, 1954`) e depois enfileira esse caminho em `self.upload_queue` (`linha 1996`). Paralelamente, `processar_fila_offline` faz `channel.offline_dir.glob("*.mp4")` (`linha 2043`): se ler durante a gravação do FFmpeg, envia arquivo truncado, recebe HTTP `422` e **move o vídeo para `quarentena/`** (`linhas 2093-2106`); se ler logo após pronto, faz upload duplicado ou apaga o arquivo (`linha 2088`) antes do `_worker_upload` processá-lo.
  - **Cenário B (`_mover_para_fila_offline`):** Na `linha 1734`, `shutil.move()` entre `/dev/shm` (`tmpfs`) e `/var/lib/foxreplay/pendentes` (`ext4`) executa `copy` + `unlink` (não-atômico), expondo o `.mp4` parcialmente copiado ao glob de `processar_fila_offline`.
- **Impacto Real em Quadra:** Exatamente durante quedas de internet ou pico de uso de RAM, jogadas legítimas são corrompidas, enviadas em duplicidade ou isoladas permanentemente em `quarentena/` e perdidas.
- **Sugestão Objetiva de Correção:**
  1. Gravar/copiar sempre com sufixo temporário (`.mp4.part` / `.jpg.part`), executar `fsync()` e publicar atomicamente com `os.replace()` para `.mp4`.
  2. Quando `fallback_disco = True`, gravar em diretório de staging em disco separado (`/var/lib/foxreplay/work/ch_<n>`) fora de `pendentes/`, movendo atomicamente (`os.replace` no mesmo filesystem `ext4`) para `pendentes/ch_<n>` somente em falha de upload.

---

### `EDGE-03` — `CRÍTICO` — OTA Update sem rollback automático pós-crash, sem assinatura criptográfica e sem `fsync()`
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:1246-1367`; `src/lib/totemRelease.js:1-81`; `src/app/api/totem/release/route.js:13-45`; `scripts/totem/install_totem.sh:217-239`.
- **Evidência Técnica:**
  - **Sem rollback após reinício:** `_executar_atualizacao_ota` cria `totem_fox.py.bak` (`linha 1337`), aplica `os.replace(tmp_path, destino)` (`linha 1340`), reporta `completed` e força saída via `os._exit(1)` (`linha 1366`). Nenhum mecanismo (`totem_fox.py` ou `foxreplay.service`) restaura `.bak`. Como `py_compile` (`linha 1323`) valida apenas sintaxe (não detecta `ImportError` ou erro em `__init__`), um bug de runtime coloca o totem em crash loop infinito (`Restart=always`), sem heartbeat para receber OTA corretiva.
  - **Falha parcial sem reversão:** No loop das `linhas 1334-1341`, se `totem_fox.py` for substituído e `display.html` falhar, o `except` (`linhas 1342-1354`) remove apenas `.ota_tmp` sem restaurar `totem_fox.py.bak`.
  - **Sem `fsync()`:** Escrita e `os.replace` (`linhas 1317, 1340`) ocorrem sem `fsync()` no arquivo nem no diretório `/opt/foxreplay`, podendo deixar o script com 0 bytes no ext4 em falta de energia durante o update.
  - **Hash SHA-256 auto-assinado:** O daemon valida `content` contra o `sha256` retornado no **mesmo JSON** de `/api/totem/release` (`linhas 1288-1290`), sem assinatura criptográfica assimétrica — um comprometimento do app web/CDN concede RCE imediato sobre toda a frota de Raspberry Pis.
- **Impacto Real em Quadra:** Uma regressão em OTA ou queda de energia durante o update pode "brickar" totens em arenas remotas (exigindo deslocamento técnico presencial); comprometimento do painel web escala para invasão total dos dispositivos na rede local das arenas.
- **Sugestão Objetiva de Correção:**
  1. Adicionar launcher/guarda mínima imutável (ou `ExecStartPre` + arquivo `.ota_pending`) que conte crashes consecutivos antes do primeiro heartbeat OK (ex.: 3 falhas em <60s) e restaure `*.bak` automaticamente.
  2. Aplicar `f.flush(); os.fsync(f.fileno())` e `os.fsync(dir_fd)` antes de `os.replace`, restaurando `.bak` no `except` em falha parcial.
  3. Assinar o manifesto de release no CI/build com chave privada **Ed25519** e verificar no daemon contra chave pública pinada localmente.

---

### `BACK-01` — `CRÍTICO` — `AUD-07`: Bucket R2 Público Único (`R2_PUBLIC_URL`) com Chaves Previsíveis Expõe Vídeos Brutos (`raw/`) e `exports/`
- **Arquivo e Linhas Exatas:** `src/app/api/totem/upload-url/route.js:89-97`; `src/lib/r2Storage.js:17-23, 67-74, 121-124`; `src/app/api/totem/replays/route.js:166, 206-213`; `src/lib/exportQueue.js:307`; `video-worker/src/storage.js:190`.
- **Evidência Técnica:**
  - `upload-url/route.js:89-91` gera um único `baseNome` (`${Date.now()}_${crypto.randomBytes(6).toString('hex')}`) para criar `videoPath = raw/${quadra_id}/${baseNome}.mp4` e `thumbPath = ${quadra_id}/${baseNome}.jpg` no **mesmo bucket** (`R2_BUCKET_NAME`).
  - Como `thumbnail_url` é pública via `${cfg.publicUrl}/${cleanKey}` (`public_replays.thumbnail_url`), o bucket precisa estar exposto publicamente (`r2.dev` ou Custom Domain). Além disso, `outputKey` em `exportQueue.js:307` é 100% determinístico (`exports/${quadraId}/${replayId}_reels_1080x1920.mp4`).
- **Impacto Real em Quadra:** Qualquer pessoa (ou bot) pega qualquer `thumbnail_url` na página pública da arena, troca `<quadra_id>/<baseNome>.jpg` por `raw/<quadra_id>/<baseNome>.mp4` e baixa o **vídeo bruto sem marca d'água da Fox Replay/patrocinadores**, sem URL assinada, sem expiração, sem rate limit, sem contabilizar métricas e ignorando pausa de arena. Com `CacheControl: 'public, max-age=432000, immutable'` (`video-worker/src/storage.js:190`), vídeos excluídos por LGPD ainda podem ficar servidos por CDN por até 5 dias.
- **Sugestão Objetiva de Correção:**
  1. Separar em **dois buckets R2**: um bucket **100% privado** (sem domínio público nem `r2.dev`) para `raw/`, `exports/` e `overlays/`, e um bucket **público** exclusivo para thumbnails (`thumbs/`).
  2. Gerar `baseNome` independentes para vídeo e thumbnail e incluir entropia aleatória em `outputKey` (`exports/${quadraId}/${replayId}_${randomHex}.mp4`).
  3. Alterar `CacheControl` no `video-worker/src/storage.js:190` para `'private, max-age=300'` (ou `'no-store'`).

---

### `FRONT-01` — `CRÍTICO` — Download "Salvar na Galeria" falha no iOS Safari (não salva em Fotos, bloqueio de User Activation pós-polling e JSON cru em erro HTTP)
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:364-372`, `459-468`, `515-562`, `847-887`; `src/app/api/replays/[replayId]/download/route.js:84-88, 105-119`; `src/lib/videoWatermark.js:1-111` (módulo morto).
- **Evidência Técnica:**
  - `dispararDownload` (`jogada/page.jsx:364-372`) cria `<a href={urlDownload} download={nomeArquivo}>`, chama `link.click()` e marca imediatamente `marcarDownloadConcluido()` (`linha 371`), exibindo `"Replay salvo! Pronto para postar"` (`linha 869`) sem verificar se o download começou ou completou.
  - **Limitação do iOS Safari:** `<a download>` com `302` + `Content-Disposition: attachment` **não salva na Galeria de Fotos (Rolo da Câmera)** do iPhone — vai para o app *Arquivos* ou abre inline em WebViews de WhatsApp/Instagram. O fluxo que oferece *"Salvar Vídeo"* direto em Fotos no iOS é `navigator.canShare({ files })` + `navigator.share({ files })` (hoje presente apenas no arquivo morto `src/lib/videoWatermark.js:66-84`, que ainda carece de guarda de tamanho para evitar OOM no Safari).
  - **Perda de User Activation pós-polling:** Quando `POST /export` retorna `202` e o download dispara dentro do callback de `setTimeout` (`linhas 459-468`), o `link.click()` programático ocorre fora do gesto do usuário e é **bloqueado silenciosamente no iOS Safari**, enquanto a UI exibe sucesso verde.
  - **Erro HTTP substitui a página por JSON cru:** Se `/api/replays/[id]/download` retornar `409`, `429` ou `500`, a navegação do `<a>` substitui a tela do atleta por texto JSON `{"error":"..."}`.
- **Impacto Real em Quadra:** Atletas no iPhone (público predominante em Beach Tennis/Padel) tocam em "Baixar Replay na Galeria", veem confirmação verde "Replay salvo!", mas o vídeo não aparece na Galeria ou nem inicia quando passa pela fila de exportação.
- **Sugestão Objetiva de Correção:**
  1. Ao concluir o polling (`status === 'ready'`), **não** chamar `link.click()` assincronamente em iOS: transformar o CTA em `"Vídeo Pronto! Toque para Salvar"` exigindo toque fresco do usuário.
  2. Com gesto fresco em dispositivos compatíveis com `navigator.canShare({ files })`, checar `Content-Length` (ex.: `<= 30 MB` para evitar OOM), baixar o `File` com barra de progresso e chamar `navigator.share({ files: [file] })` com micro-dica (*"Toque em Salvar Vídeo"*); em fallback desktop/arquivos maiores, usar copy honesto (*"Baixar MP4"*).
  3. Validar a prontidão/status via `fetch` antes de disparar o download (evitando tela branca com JSON em `409`/`429`/`500`) e remover ou consolidar `src/lib/videoWatermark.js`.

---

## 4. Achados Detalhados — Severidade `ALTO`

### `EDGE-04` — `ALTO` — Watchdog da câmera morre permanentemente se o canal for pareado antes da `rtsp_url` ser configurada
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:313`, `371`, `539-547`, `598`, `1040-1050`, `1132`, `1165-1170`.
- **Evidência Técnica:** `_iniciar_operacao_canal` (`linhas 1048-1050`) inicia `channel.watchdog_buffer_camera` uma única vez. Se `self.rtsp_url` estiver vazio no momento do pareamento Zero-Touch, as `linhas 546-547` executam `if not self.rtsp_url: return`, encerrando a thread definitivamente. Quando o heartbeat traz `nova_camera` depois (`linhas 1165-1170`), `atualizar_rtsp_url()` (`linhas 539-542`) inicia o FFmpeg sem recriar o watchdog. Como `self.camera_online` inicia `False` (`linha 313`) e só é atualizado para `True` dentro do watchdog (`linha 598`), o canal passa a reportar `camera_online: False` permanentemente.
- **Impacto Real em Quadra:** A quadra perde a reconexão automática em quedas/travamentos de RTSP e fica marcada como "Câmera Off" no NOC e na TV até reiniciar manualmente o serviço.
- **Sugestão Objetiva de Correção:** Manter o loop vivo em `watchdog_buffer_camera`: trocar `if not self.rtsp_url: return` por `if not self.rtsp_url: time.sleep(5); continue` dentro do `while self._is_running():`.

---

### `EDGE-05` — `ALTO` — Watchdog de `/dev/shm` apaga vídeos legítimos na `upload_queue` + Perda de jogadas em RAM volátil em queda/restart
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:80-81`, `681`, `1365-1366`, `1558-1559`, `1606-1637`, `1840-1877`, `1898-1904`, `1996`.
- **Evidência Técnica:** `self.upload_queue` (`linha 681`) enfileira MP4s gravados em `/dev/shm/fox_work` enquanto `_worker_upload` sobe 1 vídeo por vez (até ~155s/vídeo em 4G lento). Quando `/dev/shm > 85%`, `_verificar_e_limpar_shm()` (`linhas 1606-1623`) executa `arq.unlink()` em todos os arquivos em `GRAVACOES_DIR` com `mtime > 120s`, **sem verificar se ainda estão na `upload_queue` ou sendo enviados**. Adicionalmente, `update_totem` (`linha 1366`) e `restart_service` (`linha 1559`) chamam `os._exit(1)` imediatamente sem drenar os MP4s de `/dev/shm/fox_work` para `/var/lib/foxreplay/pendentes`.
- **Impacto Real em Quadra:** Em rajadas de lances sob 4G lento, reinícios remotos ou quedas de energia, replays já gravados somem silenciosamente da fila em RAM.
- **Sugestão Objetiva de Correção:** Rastrear arquivos em voo/enfileirados para que `_verificar_e_limpar_shm()` mova (em vez de apagar) MP4s pendentes para `pendentes/`; limitar a fila em RAM (ex.: `qsize >= 2` já grava no staging em disco); e drenar `/dev/shm/fox_work/*.mp4` para `pendentes/` em handler `SIGTERM` e antes de `os._exit(1)`.

---

### `EDGE-06` — `ALTO` — Processos FFmpeg zumbis (`kill()` sem `wait()`) e pressão severa de RAM/OOM no Raspberry Pi 3B+ (1 GB) em modo 4 câmeras + Kiosk
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:78`, `508`, `524-537`; `scripts/totem/install_totem.sh:65-69`, `120-130`, `245-271`.
- **Evidência Técnica:** Em `reiniciar_ffmpeg()` (`totem_fox.py:528-536`), após timeout de `terminate()` + `wait(timeout=4)`, o bloco `except` chama `self.processo_ffmpeg_buffer.kill()` **sem `wait()`**, acumulando processos `<defunct>`. Em Pi 3B+ (1024 MB), `install_totem.sh` só aplica `gpu_mem=16` com `--headless` (`linhas 255-271`), enquanto combina `SHM_SIZE=280M` + `ZRAM=256M` + 4 buffers RTSP (120–160 MB) + 4 FFmpegs (~100–160 MB) + Chromium (~180–300 MB) + OS (~150–200 MB) + `MAX_CONCURRENT_REMUX = 2` (`linha 78`) com `-movflags +faststart`, excedendo a RAM física.
- **Impacto Real em Quadra:** Acúmulo de zumbis em operação contínua e OOM Killer derrubando o Chromium (TV volta para o desktop) ou o daemon durante disparos simultâneos em Pi 3B+ com 3–4 câmeras + TV HDMI.
- **Sugestão Objetiva de Correção:** Chamar sempre `proc.wait(timeout=2)` após `proc.kill()`; em hosts `<= 1 GB` RAM com `> 2` canais, forçar `FOX_MAX_REMUX=1` (parametrizável por env), recomendar `--headless` no instalador e configurar `OOMScoreAdjust=-500` em `foxreplay.service`.

---

### `EDGE-07` — `ALTO` — Risco de lotação/corrupção do cartão SD: `quarentena/` sem teto nem limpeza NOC, `journald` sem limite e `config.json` sem `fsync()`
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:85`, `423`, `811-819`, `1508-1531`, `1700-1728`, `2093-2111`; `scripts/totem/install_totem.sh:217-239`.
- **Evidência Técnica:** `_coletar_arquivos_offline_todos_canais()` (`linha 1708`) ignora `"quarentena"` ao aplicar `LIMITE_FILA_BYTES = 2 GB`, e `clear_offline_queue` (`linhas 1517-1524`) usa `pasta.glob("*")` não-recursivo, deixando `ch_<n>/quarentena/` crescer sem limite. `install_totem.sh` não configura `/etc/systemd/journald.conf.d/`, permitindo escrita contínua no SD por `python3 -u` (`linha 230`). E `salvar_config()` (`linhas 811-815`) executa `os.replace` sem `f.flush(); os.fsync()` no arquivo/diretório.
- **Impacto Real em Quadra:** MicroSD lotado travando o Raspberry Pi após erros repetidos 400/422, desgaste prematuro da flash por logs contínuos e risco de `config.json` zerado (perda de pareamento) em falta de luz.
- **Sugestão Objetiva de Correção:** Impor cota FIFO para `quarentena/` (ex.: 200 MB) e incluí-la em `clear_offline_queue`; adicionar `/etc/systemd/journald.conf.d/99-foxreplay.conf` (`Storage=volatile`, `RuntimeMaxUse=32M`) no `install_totem.sh`; executar `flush` + `fsync` no arquivo e no diretório em `salvar_config()`.

---

### `EDGE-08` — `ALTO` — Kiosk sem recuperação automática do Chromium, `unclutter`/DPMS ausentes e bug de cache no fallback CDN de `qrcode.min.js`
- **Arquivo e Linhas Exatas:** `scripts/totem/install_totem.sh:76`, `245-254`; `scripts/totem/display.html:8`, `597-615`, `634-637`, `764-771`, `854-861`, `915-916`, `967-969`.
- **Evidência Técnica:** `chromium-browser --kiosk` inicia apenas via `.config/autostart/*.desktop` (sem restart se crashar), `unclutter` é instalado (`linha 76`) mas nunca iniciado e não há desativação de DPMS/screensaver (`xset s off -dpms s noblank`). Em `display.html`, quando `/qrcode.min.js` falha e o `onerror` (`linha 8`) carrega o CDN assincronamente, o primeiro `atualizarTela()` já rodou com `QRCode === undefined`, exibiu URL em texto e gravou os caches (`urlArenaRenderizada`, `qrsRenderizados`, `ultimaAssinatura`), impedindo o QR de renderizar quando o CDN termina de carregar. Além disso, `catch (e) {}` (`linhas 967-969`) congela indefinidamente o último estado se o daemon morrer.
- **Impacto Real em Quadra:** TV entra em standby após 10 min, exibe cursor do mouse, cai no desktop após crash do Chromium, exibe link em texto puro sem QR Code no fallback CDN ou mostra "Pronto para gravar" com o daemon morto.
- **Sugestão Objetiva de Correção:** Rodar Chromium em loop supervisionado (`systemd --user`), iniciar `unclutter -idle 0.5 -root` e desativar DPMS/screensaver; fazer `renderizarQR()` retornar `boolean` (só atualizando caches em `true`) + re-renderizar no `onload` do CDN; exibir alerta na TV após `>= 5` falhas consecutivas de polling.

---

### `BACK-02` — `ALTO` — `AUD-04`: `video_size_bytes` Opcional no `/api/totem/upload-url` Permite Upload Multi-GB Órfão no R2
- **Arquivo e Linhas Exatas:** `src/lib/uploadLimits.js:35-38`; `src/app/api/totem/upload-url/route.js:54-87, 94-96`; `src/lib/r2Storage.js:60-66`; `src/app/api/totem/replays/route.js:106-119, 151-164`; `docs/LGPD_R2_RETENTION.md:40-44`.
- **Evidência Técnica:** `validarTamanhoEsperado()` permite campo ausente (`ausente: true, valido: true, bytes: null`). Em `r2Storage.js:60-62`, `PutObjectCommand` omite `ContentLength` quando `bytes` é nulo, gerando URL assinada que aceita até **5 GB por PUT** no R2. Quando `POST /api/totem/replays` rejeita (`422`) o arquivo por tamanho ou MIME inválido (`linhas 106-119, 151-164`), o objeto **não é apagado** do R2, e `raw/` não possui Lifecycle Rule. Além disso, não há checagem de assinatura binária (magic bytes).
- **Impacto Real em Quadra:** Um único token de totem comprometido pode gerar 20 URLs/min sem `Content-Length` e subir dezenas de GB/min de arquivos órfãos permanentes no R2 (DoS financeiro fora do alcance do cron `/api/cron/expurgo`).
- **Sugestão Objetiva de Correção:**
  1. Tornar `video_size_bytes` e `thumbnail_size_bytes` obrigatórios em `/api/totem/upload-url` após atualizar a frota via OTA (`totem_fox.py:1751-1756` já os envia).
  2. Em `POST /api/totem/replays`, ao retornar `422`, invocar `removerArquivosReplays` imediatamente para apagar o objeto rejeitado.
  3. Adotar prefixo temporário `staging/` com Lifecycle Rule R2 de 24h (ou migrar favoritos para `favorites/` para habilitar `expire-raw-7d`).

---

### `BACK-03` — `ALTO` — `AUD-07`: Políticas RLS Permissivas (`USING (true)` para `anon`) em `replay_exports` e `arena_branding_versions`
- **Arquivo e Linhas Exatas:** `supabase/migrations/006_both_on_demand.sql:25-29`, `89-93`.
- **Evidência Técnica:** Ambas as tabelas concedem `FOR SELECT TO anon, authenticated USING (true)`, apesar de o frontend nunca consultá-las diretamente (todo acesso é feito server-side via `supabaseAdmin`).
- **Impacto Real em Quadra:** Qualquer pessoa com a `NEXT_PUBLIC_SUPABASE_ANON_KEY` pode consultar `/rest/v1/replay_exports?select=*` e enumerar `replay_id`s inclusive de **arenas pausadas**, ler `output_key` (combinável com `BACK-01` para baixar exports direto) e ler `error_message` cru de FFmpeg (anulando a sanitização de erros da API). O mesmo expõe `overlay_key` e `config` em `arena_branding_versions`.
- **Sugestão Objetiva de Correção:** Criar migração incremental (`017_*.sql`) executando `DROP POLICY` das políticas públicas e `REVOKE SELECT ON public.replay_exports, public.arena_branding_versions FROM anon;` (restringindo acesso a `service_role` / `is_super_admin()` / dono da arena).

---

### `BACK-04` — `ALTO` — `AUD-07`: Bypass da Pausa de Arena (`arenas.ativa = false`) nas Rotas Públicas de Playback, Export e Download
- **Arquivo e Linhas Exatas:** `src/app/api/replays/[replayId]/playback/route.js:33-59, 88-90`; `src/app/api/replays/[replayId]/export/route.js:60-86`; `src/app/api/replays/[replayId]/download/route.js:37-45`.
- **Evidência Técnica:** As três rotas públicas consultam `replays -> quadras -> arenas` usando `getSupabaseAdmin()` (`service_role`, que contorna RLS e `public_replays`) **sem selecionar nem validar `arenas.ativa`**.
- **Impacto Real em Quadra:** Mesmo após o NOC pausar uma arena (`ativa = false` por inadimplência, rescisão ou incidente LGPD), qualquer link `/jogada?id=<uuid>` continua entregando URL assinada de vídeo, consumindo CPU FFmpeg na VPS e permitindo downloads normalmente.
- **Sugestão Objetiva de Correção:** Incluir `ativa` no `SELECT` aninhado de `arenas` nas 3 rotas e retornar HTTP `404` quando `replay.quadras?.arenas?.ativa === false`.

---

### `BACK-05` — `ALTO` — `AUD-05`: Rate Limit Aplicado APÓS Autenticação Permite Amplificação de Queries SQL/Auth Sem Limite
- **Arquivo e Linhas Exatas:** `src/app/api/totem/{heartbeat,upload-url,replays,release}/route.js`; `src/lib/totemAuth.js:67-97`; `src/app/api/admin/{arenas,dispositivos,dispositivos/commands,dispositivos/logs,dispositivos/rotate-token}/route.js`; `src/app/api/auth/change-password/route.js:14-22`; `src/app/api/replays/[replayId]/route.js:64-72`; `src/app/api/cache/revalidate-arena/route.js:16-24`.
- **Evidência Técnica:** Em todas as rotas autenticadas, `autenticarTotem()` ou `autenticarUsuarioApi()` executa **antes** de `verificarRateLimit()`. Cada requisição com token inválido em `/api/totem/*` dispara **2 queries SQL** no Postgres (`token_hash` + fallback `token_autenticacao` em `totemAuth.js:67-97`); em `/api/admin/*` e demais rotas, dispara chamada de rede ao GoTrue (`supabaseAdmin.auth.getUser()`).
- **Impacto Real em Quadra:** Um atacante sem credencial pode enviar rajadas de Bearer tokens aleatórios contra `/api/totem/heartbeat` e saturar o pool de conexões do Supabase/Postgres, interrompendo a gravação de replays em todas as arenas no horário de pico.
- **Sugestão Objetiva de Correção:** Aplicar um **pré-rate-limit por IP** antes da autenticação (ex.: `120 req/min` por IP em `/api/totem/*` para suportar NAT multi-câmera e `60 req/min` por IP em `/api/admin/*`), mantendo o limite secundário por `dispositivo.id`/`user.id` após autenticar.

---

### `BACK-06` — `ALTO` — Video Worker: FFmpeg Sem `-protocol_whitelist file`/Limites de Duração-Resolução e Loop Infinito de Re-claim (`claim_next_video_job`)
- **Arquivo e Linhas Exatas:** `video-worker/src/processor.js:59-63, 85-125`; `video-worker/src/validator.js:10-43, 77-81`; `supabase/migrations/014_fast_download_priority_queue.sql:49-79`.
- **Evidência Técnica:**
  1. `ffprobe`/`ffmpeg` rodam sobre `rawFilePath` sem `-protocol_whitelist file` e sem validar `format.format_name` (deveria exigir `mp4`/`mov`). Sem validação de magic bytes no upload, playlists maliciosas com extensão `.mp4` podem acionar demuxers perigosos.
  2. `probeVideo()` não limita `duration` máxima nem resolução (`width`/`height`), e o `ffmpeg` não recebe `-t` máximo (um MP4 pequeno com horas de tela preta ou resolução 16K exaure CPU/RAM).
  3. Em `014_fast_download_priority_queue.sql:49-79`, a recuperação de jobs `processing` com heartbeat expirado **não checa `tentativas < max_tentativas`**: um vídeo que derrube o container por OOM/SIGKILL antes do `catch` em `worker.js:181` é re-capturado em loop infinito a cada 5 minutos.
- **Impacto Real em Quadra:** Um único arquivo corrompido ou malicioso derruba continuamente o `video-worker`, travando os downloads de todas as arenas; risco adicional de SSRF/leitura local na VPS se demuxers externos estiverem ativos.
- **Sugestão Objetiva de Correção:** Passar `'-protocol_whitelist', 'file'` no `ffprobe`/`ffmpeg`, validar `format_name`, `duration <= 120`, `width <= 4096`, `height <= 4096` e passar `'-t', '120'` no `ffmpeg`; em nova migração `017_*.sql`, filtrar `GREATEST(tentativas, attempts) < max_tentativas` em `claim_next_video_job` e encerrar como `failed` jobs expirados que atingiram o limite.

---

### `BACK-07` — `ALTO` — Falha Silenciosa na Exclusão de Arquivos R2/Storage em Remoção LGPD (`DELETE /api/replays/[replayId]`) e no Expurgo (`/api/cron/expurgo`)
- **Arquivo e Linhas Exatas:** `src/app/api/replays/[replayId]/route.js:171-187`; `src/app/api/cron/expurgo/route.js:26-49`; `src/lib/mediaCleanup.js:30-48`.
- **Evidência Técnica:** Ambas as rotas removem primeiro o registro em `public.replays` e só depois chamam `removerArquivosReplays()`. Em `mediaCleanup.js:35-45`, falhas no Supabase Storage ou `deleteR2Objects()` são engolidas via `console.error`, enquanto a API responde HTTP `200 { ok: true }`.
- **Impacto Real em Quadra:** Em erro transitório do R2 durante exclusão LGPD (Art. 18), o NOC exibe sucesso ao DPO/admin, mas o `.mp4` permanece armazenado sem registro no banco para retentativa (risco de não-conformidade LGPD e órfãos permanentes em `raw/`).
- **Sugestão Objetiva de Correção:** Apagar os objetos R2/Storage **antes** do `DELETE` no banco em `DELETE /api/replays/[replayId]` (retornando `502` se falhar) ou registrar chaves pendentes em tabela `storage_delete_outbox` processada em lotes pelo `/api/cron/expurgo`.

---

### `FRONT-02` — `ALTO` — Fullscreen simulado fica ATRÁS do `<header>` no iOS Safari (stacking context) e fullscreen nativo descarta overlays
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:72-123`, `676`, `693`, `734-834`; `src/app/globals.css:32-40`.
- **Evidência Técnica:**
  1. `<header>` (`linha 676`) tem `relative z-20` e `<main>` (`linha 693`) tem `relative z-10`. O modo `telaCheiaSimulada` (`linhas 737-738`: `fixed inset-0 z-50`) vive **dentro de `<main>`**: em CSS, `z-50` preso em um stacking context `z-10` fica **atrás** do `<header>` (`z-20`). No iOS Safari (onde `requestFullscreen` no `<div>` não existe e entra `telaCheiaSimulada`), o cabeçalho "Voltar / FOX REPLAY" flutua sobre o topo do vídeo.
  2. `controlsList="nodownload nofullscreen"` (`linha 757`) não bloqueia o AVPlayer nativo do iOS (gesto de pinça/botão nativo), que descarta os overlays DOM (`linhas 784-812`) sem listeners `webkitbeginfullscreen`/`webkitendfullscreen`.
  3. O botão customizado de fullscreen (`linha 819`: `bottom-14`) colide com controles nativos em telas compactas, e `telaCheiaSimulada` não trava `body { overflow: hidden }` nem aplica `safe-px` para notch em landscape.
- **Impacto Real em Quadra:** No iPhone, tocar em tela cheia mantém o header da página cobrindo o topo do vídeo; usar o gesto nativo de fullscreen faz as logos da Arena e da Fox desaparecerem.
- **Sugestão Objetiva de Correção:** Renderizar `telaCheiaSimulada` via `createPortal(..., document.body)` (ou remover `z-10` de `<main>` quando ativo) travando scroll do `body` e aplicando `safe-px`; considerar controles leves customizados quando `!jaTemMarcasNoVideo` para impedir fuga ao AVPlayer nativo sem overlays.

---

### `FRONT-03` — `ALTO` — Inconsistência entre promessa comercial de patrocinadores no Dashboard, Preview de `/jogada` e vídeo exportado
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:655`, `781-832`, `938-971`; `src/app/dashboard/components/ArenaSponsorsCard.jsx:28-30`, `106-182`; `src/lib/brandingService.js:57`, `201-250`.
- **Evidência Técnica:** `ArenaSponsorsCard.jsx` exibe prévia 9:16 com 2 patrocinadores no rodapé do vídeo e declara que *"elas são gravadas automaticamente em 100% dos downloads dos atletas"*. Porém `brandingService.js:57` fixa `show_sponsors: false` (o PNG 1080×1920 não desenha patrocinadores) e `/jogada` (`linhas 781-832`) também não exibe patrocinadores sobre o vídeo (apenas abaixo dos botões nas `linhas 938-971`). Além disso, `jaTemMarcasNoVideo` (`jogada/page.jsx:655`) usa `includes('/final/')` em vez da flag explícita `!dados.hasRawKey`.
- **Impacto Real em Quadra:** Risco comercial e contratual direto com gestores de arena que vendem cotas de patrocínio baseados na prévia do dashboard esperando que os logos apareçam nos vídeos compartilhados.
- **Sugestão Objetiva de Correção:** Alinhar produto e código: ou ativar a renderização real dos patrocinadores no overlay (`brandingService.js` + player `/jogada`), ou ajustar imediatamente a prévia e o texto de `ArenaSponsorsCard.jsx` para refletir exibição na página do replay. Substituir `includes('/final/')` por booleano explícito retornado pela API.

---

### `FRONT-04` — `ALTO` — Bugs de resiliência no Polling de Exportação em 4G: loop paralelo pós-minimização, reset de timeout, clique duplo e crash em erro HTML
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:380-499`, `515-562`.
- **Evidência Técnica:**
  1. Em `onVisibilityChange` (`linhas 480-488`), ocultar a aba limpa `timerId` mas não aborta `activeController` em andamento; ao retornar enquanto o `fetch` 4G ainda está em voo, `else if (!timerId)` cria um **segundo loop paralelo** (ambos reagendando `agendarProximo()`).
  2. `exportStatus` está no array de dependências do `useEffect` (`linha 499`), zerando `tentativas` e `inicioMs` na transição `pending → processing` (estendendo polling para até 240s).
  3. Em pré-render silencioso (`modoAtivo === false`), `payload.status === 'failed'` (`linhas 447-455`) retorna sem chamar `setExportState`, travando o estado anterior.
  4. `baixarVideo` (`linhas 515-562`) não tem lock síncrono (`useRef`) contra clique duplo e executa `await res.json()` (`linha 541`) sem `.catch(() => null)`, exibindo `SyntaxError` cru no toast se o edge retornar HTML `502`/`504`.
- **Impacto Real em Quadra:** Em 4G instável, minimizar o navegador para checar o WhatsApp dispara loops duplicados (estourando rate limit de `/export`) ou mostra erro técnico cru ao atleta.
- **Sugestão Objetiva de Correção:** Rastrear `inFlightRef` / abortar `activeController` em `hidden`; depender de booleano `emFila` (não da string `exportStatus`); atualizar `setExportState` em `failed` silencioso; respeitar `Retry-After` em `429` e abortar em `400`/`404`; usar `downloadLockRef` e `res.json().catch(() => null)` em `baixarVideo`.

---

### `FRONT-05` — `ALTO` — Erros de rede silenciados em `/arena/[arenaId]` exibem falsamente "Nenhum lance gravado" + queries sem `AbortController` + spinner preso
- **Arquivo e Linhas Exatas:** `src/app/arena/[arenaId]/ArenaClient.jsx:138-153`, `297-338`, `341-407`, `434-473`; `src/app/arena/[arenaId]/components/ArenaReplaysGrid.jsx:39`, `62-80`, `95-103`, `121-124`; `src/app/arena/[arenaId]/page.jsx:8-16, 81-82`; `src/app/components/HomeClient.jsx:29, 122-126`.
- **Evidência Técnica:** `ArenaClient.jsx:462-466` captura falhas de rede apenas com `console.error`, sem estado de erro: se a lista estiver vazia, `ArenaReplaysGrid.jsx:62-80` renderiza **"Nenhum lance gravado"**; se havia itens, mostra replays do filtro anterior sob os botões do novo filtro. As queries Supabase (`linhas 377-400`) não usam `.abortSignal()`. `abrindoReplayId` (`ArenaReplaysGrid.jsx:39, 95-98`) e `entrandoArenaId` (`HomeClient.jsx:29`) ficam presos se o usuário voltar via bfcache no iOS Safari. Além disso, o SSR usa `America/Sao_Paulo` enquanto o client usa o fuso local do aparelho (`linhas 138-144`).
- **Impacto Real em Quadra:** Em 4G fraco, o atleta filtra a quadra, toma erro de rede invisível, lê "Nenhum lance gravado" e acredita que o totem falhou; ao voltar pelo gesto do iOS, o card pode permanecer travado no spinner.
- **Sugestão Objetiva de Correção:** Criar estado `erroReplays` com banner e botão **"Tentar Novamente"**; passar `AbortController` para `.abortSignal()`; limpar `abrindoReplayId`/`entrandoArenaId` no evento `pageshow` + timeout; padronizar cálculos de data em `America/Sao_Paulo` no client.

---

### `FRONT-06` — `ALTO` — `sanitizarRedirect()` vulnerável a bypass com caracteres de controle (`/\t/evil.com`) e `/entrar` em cadastro sem restrição de papel
- **Arquivo e Linhas Exatas:** `src/lib/auth.js:21-28`; `src/app/entrar/page.jsx:86-92`, `201`; `src/app/login/page.jsx:7-14`.
- **Evidência Técnica:** `sanitizarRedirect` checa apenas `!startsWith('/') || startsWith('//') || includes('\\')`. Segundo o padrão WHATWG URL (Chrome/Safari), caracteres de controle ASCII (`\t`, `\r`, `\n`, `\x00-\x1F`) são removidos no parse: `/%09/evil.com` passa na validação atual e redireciona para `https://evil.com/`. Em `entrar/page.jsx:201`, o cadastro pula `resolverDestinoPorPapel()`, e `login/page.jsx:10` não normaliza query params em array.
- **Impacto Real em Quadra:** Permite campanhas de phishing usando o domínio oficial `foxreplay.com.br/entrar?redirect=/%09/evil.com`.
- **Sugestão Objetiva de Correção:** Rejeitar `[\u0000-\u001F\u007F]` e validar via `new URL(limpo, 'https://foxreplay.invalid')`, exigindo `parsed.origin === 'https://foxreplay.invalid'` e retornando `${parsed.pathname}${parsed.search}${parsed.hash}`. Aplicar `resolverDestinoPorPapel` também no cadastro.

---

### `FRONT-07` — `ALTO` — `AUD-14`: Crash client-side em `<Image>` público sem `validarUrlHttp`, "URL externa" quebrada por CSP/allowlist e over-fetching RSC
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:702-709, 798-805, 953-961`; `src/app/arena/[arenaId]/ArenaClient.jsx:646, 660`; `src/app/arena/[arenaId]/page.jsx:50, 57, 169-175`; `src/components/ImageUploadField.jsx:148-166`; `next.config.mjs:26`; `src/lib/brandingService.js:72-107`.
- **Evidência Técnica:** `/jogada` e `/arena/[arenaId]` passam `logoArena` e `p.logo_url` diretamente ao `<Image>` sem `validarUrlHttp` (uma string malformada no JSON derruba a página inteira por ausência de `error.jsx`). `ImageUploadField.jsx:154-166` ainda oferece *"Ou colar URL externa"*, mas qualquer domínio fora de Supabase/R2 é bloqueado pelo CSP `img-src` (`next.config.mjs:26`) e descartado pelo `brandingService.js:72-107`. Em paralelo, `/arena/[arenaId]` consulta e serializa `patrocinadores` no RSC sem jamais renderizá-lo.
- **Impacto Real em Quadra:** Gestores colam URL externa que quebra silenciosamente na quadra e na exportação; uma URL inválida derruba o player inteiro para todos os atletas da arena.
- **Sugestão Objetiva de Correção:** Criar helper `urlImagemSegura(url)` e aplicá-lo em todo `<Image>` dinâmico; remover ou restringir `"Ou colar URL externa"` à allowlist Supabase/R2 em `ImageUploadField.jsx`; remover `patrocinadores` do `SELECT` em `/arena/[arenaId]`.

---

## 5. Achados Detalhados — Severidade `MÉDIO`

### `EDGE-09` — `MÉDIO` — `AUD-10`: Credenciais RTSP expostas em `/proc/<pid>/cmdline` e logs de exceção pontuais sem sanitização
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:447`, `504`, `611`, `1210`, `1446`, `1999`; `scripts/totem/install_totem.sh`.
- **Evidência Técnica:** `self.rtsp_url` com usuário e senha é passado via argv para `ffmpeg` (24/7) e `ffprobe`, legível via `/proc/<pid>/cmdline` sem `hidepid=2` (inclusive pelo processo do Chromium rodando sob o mesmo `$TARGET_USER`). Nos `print()` das `linhas 611, 1210, 1999`, `err` é impresso sem `sanitizar_segredos_log()`.
- **Impacto Real em Quadra:** Comprometimento local do navegador Kiosk permite extrair as senhas de todas as câmeras IP da arena.
- **Sugestão Objetiva de Correção:** Montar `/proc` com `hidepid=2` no `install_totem.sh`, isolar o usuário do Kiosk do usuário do daemon `foxreplay` e envolver todos os `print(err)` com `sanitizar_segredos_log()`.

---

### `EDGE-10` — `MÉDIO` — Detecção cega da porta serial do Arduino (`portas_encontradas[0]`) e fallback indevido de canal inexistente para Canal 1
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:2171-2212`.
- **Evidência Técnica:** `porta_alvo = portas_encontradas[0]` (`linhas 2177-2188`) abre a primeira `/dev/ttyUSB*` ou `/dev/ttyACM*` em ordem arbitrária sem validar se é o Arduino (em Pi com modem 4G USB, trava no modem). Na `linha 2201`, `alvo = self.obter_canal(canal_num) or self.canal_principal` redireciona disparos de pinos/canais não configurados (ex.: ruído em D4) para a Quadra 1.
- **Impacto Real em Quadra:** Botões físicos param de funcionar em arenas com modem 4G USB; ruído elétrico em pinos livres gera gravações fantasmas na Quadra 1.
- **Sugestão Objetiva de Correção:** Suportar `FOX_SERIAL_PORT` / regra `udev` (`/dev/fox-arduino`), filtrar `list_ports` por VID/PID conhecidos (ou handshake `FOX_ARDUINO_READY`) e remover `or self.canal_principal` na `linha 2201`.

---

### `EDGE-11` — `MÉDIO` — `requests.Session` compartilhada entre threads, quarentena precipitada em HTTP 400/422 e objetos órfãos no R2
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:669`, `945`, `1147`, `1216`, `1248`, `1759-1838`, `2093-2111`.
- **Evidência Técnica:** Uma única `requests.Session()` (`linha 669`) é usada concorrentemente por até 8 threads de heartbeat + uploads + comandos (não thread-safe). Em `processar_fila_offline` (`linhas 2093-2111`), uma única falha 400/422 (ex.: relógio errado antes do NTP no R2) move imediatamente o vídeo para `quarentena/`. E se o `PUT` no R2 (`linha 1785`) concluir mas `POST /api/totem/replays` (`linha 1822`) falhar por oscilação 4G, o retry gera nova Signed URL e reenvia tudo, deixando o primeiro MP4 órfão no R2.
- **Impacto Real em Quadra:** Falhas intermitentes em multi-câmera, quarentena definitiva de vídeos válidos pós-boot sem NTP e objetos órfãos cobrados no R2.
- **Sugestão Objetiva de Correção:** Usar `requests.Session()` por thread via `threading.local()`; aplicar 2–3 retentativas curtas específicas no passo `POST /api/totem/replays` reutilizando a mesma `publicUrl`; exigir `N >= 3` falhas de validação antes de quarentenar.

---

### `EDGE-12` — `MÉDIO` — Atropelamento do QR Code em modo single-camera (4G lento) e sensibilidade a saltos NTP (Pi sem RTC) no Multi-QR
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:883-922`, `1648`, `1854-1855`, `1995`; `scripts/totem/display.html:698-701`, `793-796`, `825`, `940-956`.
- **Evidência Técnica:** Em single-camera, `COOLDOWN_SEGUNDOS = 20` permite um 2º lance enquanto o 1º ainda sobe em 4G; quando o 2º muda para `"enviando"` (`linha 1995`), `_ao_mudar_estado_canal` (`linhas 887-892`) sobrescreve `replay_pronto` com `modo: "gravando"`, escondendo o QR do Lance 1 antes dos 90s. No Multi-QR, `expira_display_em_ms` usa wall-clock (`time.time()`), vulnerável a saltos NTP pós-boot no Pi sem RTC. E `display.html:701` interpola `rep.channel_index` em `querySelector` sem coerção numérica.
- **Impacto Real em Quadra:** Atletas perdem o QR Code na TV durante sequência rápida de jogadas ou veem cards sumirem/travarem após sincronização NTP.
- **Sugestão Objetiva de Correção:** Enviar `ttl_ms` relativo e controlar expiração no browser via `performance.now()` (coagindo `Number(rep.channel_index) || 1`); em single-camera, exibir indicador discreto de "Processando próximo lance" sem remover o QR ativo.

---

### `BACK-08` — `MÉDIO` — `AUD-05`: Fallback Em Memória Fail-Open em Serverless, `X-Real-IP` Fora da Vercel e Ausência de Limite por E-mail em `forgot-password`
- **Arquivo e Linhas Exatas:** `src/lib/rateLimit.js:50-79, 148-199, 221-226`; `src/app/api/auth/forgot-password/route.js:15-26`; `src/app/api/cron/expurgo/route.js:6-20`.
- **Evidência Técnica:** Se o Upstash falhar/expirar em 2s ou faltar env, `rateLimit.js` cai silenciosamente em `Map` efêmero por instância serverless. Fora da Vercel, `x-real-ip` tem precedência sobre `x-forwarded-for` (spoofável) e ausência de IP agrupa clientes em `ip:unknown`. `forgot-password` limita apenas por IP (5 req/15 min), permitindo *email bombing* via rotação de IP. `/api/cron/expurgo` e a RPC `vincular_totem_por_codigo` não possuem rate limit.
- **Impacto Real em Quadra:** Queda de proteção distribuída em incidentes Upstash e risco de esgotar cota SMTP do Supabase via spam de redefinição de senha.
- **Sugestão Objetiva de Correção:** Suportar `failClosed` / alerta em produção sem Upstash; adicionar segundo `verificarRateLimit` em `forgot-password` por `hashSha256(email)` (3 req/15 min); aplicar rate limit por IP em falhas `401` do cron e migrar ativação para Route Handler protegido.

---

### `BACK-09` — `MÉDIO` — `AUD-10` / `016` Multi-Câmera: Spoofing de `host_id` no Heartbeat Permite Supressão Cross-Arena de Comandos em Lote
- **Arquivo e Linhas Exatas:** `src/app/api/totem/heartbeat/route.js:71-72, 85-86, 119-127`; `src/app/api/admin/dispositivos/commands/route.js:199-230, 247-285`.
- **Evidência Técnica:** Qualquer totem pode enviar `host_id` e `canal_indice` arbitrários no heartbeat. Em `commands/route.js:200-230`, a deduplicação de comandos `HOST_SCOPED_ACTIONS` agrupa por `hostKey` globalmente sem incluir `arena_id`, elegendo apenas o menor `canal_indice`.
- **Impacto Real em Quadra:** Um totem comprometido da Arena A pode enviar o `host_id` de um Raspberry Pi da Arena B com `canal_indice: 1`, suprimindo atualizações OTA ou reboots em lote da Arena B.
- **Sugestão Objetiva de Correção:** Compor a chave de agrupamento com escopo de arena (`${arenaId}:${rawHostId}`) em `commands/route.js:206` e bloquear no heartbeat a adoção de um `host_id` já vinculado a outra `arena_id`.

---

### `BACK-10` — `MÉDIO` — `AUD-10`: Legado `token_autenticacao` Ativo, TOCTOU em `GET /api/totem/pair`, Segredos em `pareamentos` e Bug em `mascararUrlRtsp`
- **Arquivo e Linhas Exatas:** `supabase/migrations/011_security_lote3_device_tokens.sql:14, 128`; `src/lib/totemAuth.js:81-109`; `src/app/api/totem/pair/route.js:38-49, 113-157`; `src/app/api/cron/expurgo/route.js:52-57`; `src/lib/validators.js:6, 33-36`.
- **Evidência Técnica:** (1) `token_autenticacao` em texto plano continua na tabela e no fallback de `totemAuth.js` e `validar_totem`. (2) `GET /api/totem/pair` faz `SELECT` + `UPDATE` sem `.eq('status', 'vinculado')` (TOCTOU em 2 GETs simultâneos), salva `pair_secret` em texto claro e mantém `token_gerado`/`camera_url` por até 25h se não consumido. (3) Em `validators.js:6`, `RTSP_CREDS_REGEX = /(rtsps?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi` para no primeiro `@`: senhas contendo `@` (ex.: `F0x@2026`) vazam o trecho posterior ao `@` para o JSON do NOC.
- **Impacto Real em Quadra:** Senhas RTSP com `@` (muito comuns em Intelbras/Hikvision) vazam parcialmente no painel NOC; tabela `pareamentos` expõe tokens válidos por até 25h.
- **Sugestão Objetiva de Correção:** Confirmar 0 registros legados em produção e remover fallback/coluna `token_autenticacao` em migração `017`; tornar o resgate de `GET /api/totem/pair` atômico (`UPDATE ... WHERE id=$1 AND status='vinculado' RETURNING ...`) com hash de `pair_secret` e limpeza em 15–60 min; corrigir `mascararUrlRtsp` usando `new URL()` ou o último `@` antes da primeira `/` de path.

---

### `BACK-11` — `MÉDIO` — `AUD-14`: CSP com `'unsafe-inline'`, Wildcards Amplos (`*.supabase.co`/`*.r2.dev`), Falta `Cache-Control: no-store` e `semver` ReDoS
- **Arquivo e Linhas Exatas:** `next.config.mjs:20-34, 42-58, 71-107`; `src/app/api/admin/arenas/route.js:348-360`; `src/app/api/admin/dispositivos/rotate-token/route.js:94-101`; `src/app/api/totem/{pair,heartbeat}/route.js`; `package-lock.json`.
- **Evidência Técnica:** `next.config.mjs:23` mantém `script-src 'self' 'unsafe-inline'` em produção (enfraquecendo proteção contra roubo de cookies `@supabase/ssr`) e usa wildcards `*.supabase.co`, `*.r2.dev` e `*.r2.cloudflarestorage.com` em CSP e `images.remotePatterns`. Faltam `COOP`/`CORP` e `Cache-Control: no-store` nas respostas com segredos (`linkAtivacao`, `novo_token`, `pair_secret`, `camera_url`). `npm audit` reporta 1 vulnerabilidade `moderate` em `semver` (`GHSA-rfgr-cjwv-66j6`, `fixAvailable: true`).
- **Impacto Real em Quadra:** Qualquer XSS em componente web permitiria sequestro de conta Super Admin/Gestor; proxies intermediários podem reter tokens/links de ativação; `/_next/image` pode atuar como proxy para buckets de terceiros.
- **Sugestão Objetiva de Correção:** Adotar CSP com nonce por requisição em `src/proxy.js`, fixar origens exatas via env vars no CSP e `remotePatterns`, adicionar header `Cache-Control: no-store` em `/api/(.*)` + `Cross-Origin-Opener-Policy: same-origin`, e rodar `npm audit fix` na raiz.

---

### `BACK-12` — `MÉDIO` — R2 Signed URLs: Download Herda `Cache-Control: public, max-age=432000, immutable`, TTL de 30min no Bruto e Redirect Legado Sem Allowlist
- **Arquivo e Linhas Exatas:** `src/lib/r2Storage.js:127-154`; `video-worker/src/storage.js:190`; `src/app/api/replays/[replayId]/playback/route.js:139, 143`; `src/app/api/replays/[replayId]/download/route.js:85, 106, 122-128`.
- **Evidência Técnica:** `createR2SignedDownloadUrl()` não define `ResponseCacheControl`, herdando `'public, max-age=432000, immutable'` do objeto salvo pelo worker. `createR2SignedGetUrl()` fixa `ResponseCacheControl: 'private, max-age=1800'` (30 min) para vídeo bruto de 30s, ignorando `expiresInSeconds`. E `download/route.js:122-128` redireciona para `replay.video_url` legado sem validar origem na allowlist.
- **Impacto Real em Quadra:** Proxies de Wi-Fi público da arena podem cachear downloads assinados por 5 dias; link do vídeo bruto sem marca d'água permanece reutilizável por 30 minutos; risco de Open Redirect em registros legados corrompidos.
- **Sugestão Objetiva de Correção:** Definir `ResponseCacheControl: 'private, no-store'` em `createR2SignedDownloadUrl`, reduzir TTL do playback bruto para `300`–`600s` sincronizado com `ResponseCacheControl`, e validar allowlist de origem no fallback de `download/route.js:122`.

---

### `BACK-13` — `MÉDIO` — Pixel-Flood OOM via `sharp` Sem `limitInputPixels`, Escrita Não-Atômica no Cache do Worker e `http:` Aceito na Allowlist SSRF
- **Arquivo e Linhas Exatas:** `src/lib/brandingService.js:65, 81, 185-199`; `video-worker/src/branding.js:38, 54, 190, 208-222`.
- **Evidência Técnica:** `sharp(inputBuffer)` usa o teto padrão (~268M pixels ≈ 1 GB de RAM descomprimida), permitindo OOM com PNG sólido de ~100 KB e 16000×16000 px. Em `video-worker/src/branding.js:190`, `fs.writeFile(cacheFile, buf)` sobrescreve sem `.tmp` + `rename` (race condition com `WORKER_CONCURRENCY >= 2`). Ambas as allowlists SSRF aceitam `http:` mesmo em produção.
- **Impacto Real em Quadra:** Uma logo malformada pode derrubar o worker ou função serverless por OOM; concorrência no cache corrompe a logo da arena durante picos de exportação.
- **Sugestão Objetiva de Correção:** Instanciar `sharp(inputBuffer, { limitInputPixels: 25_000_000, sequentialRead: true })`, tornar `branding.js:190` atômico (`tmp` + `rename`) e exigir `protocol === 'https:'` quando `NODE_ENV === 'production'`.

---

### `BACK-14` — `MÉDIO` — Race Condition no Claim de `totem_commands`, Bloat de `totem_logs` e Abuso de `favoritos` Contra Expurgo de 5 Dias
- **Arquivo e Linhas Exatas:** `src/app/api/totem/heartbeat/route.js:189-194, 223-244`; `supabase/migrations/002_security_scalability.sql:273-277`; `supabase/migrations/006_both_on_demand.sql:236-239`.
- **Evidência Técnica:** Em `heartbeat/route.js:234-240`, `.update({ status: 'running' }).eq('id', cmd.id).eq('status', 'pending')` não usa `.select('id').maybeSingle()` — dois heartbeats simultâneos podem executar o mesmo comando duas vezes. Em `002:273-277`, qualquer conta gratuita pode favoritar replays ilimitados (inclusive de arenas pausadas), impedindo `expurgar_replays_antigos()` (`006:236-239`) de removê-los eternamente. Em `heartbeat`, um totem comprometido pode gravar ~1,7 GB/dia em `totem_logs`.
- **Impacto Real em Quadra:** Reboots/updates remotos duplicados no Raspberry Pi; abuso de favoritos trava o expurgo LGPD de 5 dias e infla custos de R2.
- **Sugestão Objetiva de Correção:** Usar `.select('id').maybeSingle()` no claim de `totem_commands`; impor cota de favoritos por usuário gratuito (ex.: 50–100) + `EXISTS` em `public_replays` no `WITH CHECK` de `favoritos`; reduzir `totem_heartbeat_post` de `15` para `6 req/min`.

---

### `FRONT-08` — `MÉDIO` — Ausência de estados de buffering/stall (`onWaiting`/`onStalled`), perda de `currentTime` na renovação de URL e erro inicial sem retry em `/jogada`
- **Arquivo e Linhas Exatas:** `src/app/jogada/page.jsx:286-346`, `623-639`, `745-779`.
- **Evidência Técnica:** O `<video>` (`linhas 745-760`) só trata `onError` e `onLoadedData` (sem `onWaiting`/`onStalled`/`onPlaying`). Ao renovar URL expirada (`linhas 333-346`), `key={dados?.videoUrl}` (`linha 746`) remonta o `<video>` perdendo `currentTime` e sem `AbortController`. E na falha inicial por oscilação 4G (`linhas 623-639`), a tela afirma que o vídeo pode ter sido removido e oferece apenas **"Voltar para o Início"**, sem botão **"Tentar Novamente"**.
- **Impacto Real em Quadra:** Micro-queda no 4G ao escanear o QR Code faz o atleta achar que o vídeo foi apagado e o expulsa para a Home.
- **Sugestão Objetiva de Correção:** Diferenciar `404` real de erro de rede/`429`/`5xx` com botão **"Tentar Novamente"**; tratar `onWaiting`/`onStalled` com timer (6s) exibindo opção de recarregar; preservar e restaurar `currentTime` após renovação de URL assinada.

---

### `FRONT-09` — `MÉDIO` — Content Spoofing via `?error_description=` em `/redefinir-senha`, `token_hash` mantido na URL e erros técnicos crus na UI
- **Arquivo e Linhas Exatas:** `src/app/redefinir-senha/page.jsx:14-17, 73-76, 119-123`; `src/app/entrar/page.jsx:206-207`; `src/components/ImageUploadField.jsx:74-78`; `src/app/dashboard/page.jsx:434, 645, 689`.
- **Evidência Técnica:** `/redefinir-senha` renderiza `searchParams.get('error_description')` diretamente na caixa de erro sem allowlist e mantém `token_hash`/`code` visíveis na URL/histórico. `ImageUploadField.jsx:75-77` expõe mensagens internas de migração SQL, e `entrar/page.jsx:207` + `dashboard/page.jsx` exibem `err.message` cru do Supabase/PostgREST (permitindo enumeração de e-mails via `"User already registered"`).
- **Impacto Real em Quadra:** Vetor de engenharia social no domínio oficial e vazamento de detalhes internos de banco/auth.
- **Sugestão Objetiva de Correção:** Mapear `error_code` para mensagens fixas em português em `/redefinir-senha`, copiar `token_hash`/`code` para state/ref no mount e limpar a URL com `history.replaceState`; centralizar tradutor genérico de erros Supabase/Storage.

---

### `FRONT-10` — `MÉDIO` — Exposição desnecessária de `video_url` no Dashboard, `usuario_id` em `GET /api/replays/[replayId]` e resíduo de `token_autenticacao` em `NocLogsModal`
- **Arquivo e Linhas Exatas:** `src/app/dashboard/page.jsx:515, 526, 758`; `src/app/api/replays/[replayId]/route.js:39, 108`; `src/app/admin/components/NocLogsModal.jsx:190`.
- **Evidência Técnica:** `dashboard/page.jsx:515, 526` seleciona `video_url` na moderação sem que `ModerationModal.jsx` o utilize (e `linha 758` referencia `arena.email_contato`, ausente no SELECT). `GET /api/replays/[replayId]` (`route.js:39, 108`) retorna `replay.quadras` completo contendo `arenas.usuario_id`. `NocLogsModal.jsx:190` ainda lê fallback legado `dispLogs.token_autenticacao?.slice(-8)`.
- **Impacto Real em Quadra:** Superfície de dados maior do que necessário no payload do navegador e risco de regressão futura.
- **Sugestão Objetiva de Correção:** Remover `video_url` dos `SELECT`s em `dashboard/page.jsx:515,526`, projetar `quadras` sem `usuario_id` na resposta de `GET /api/replays/[replayId]` e remover `dispLogs.token_autenticacao` em `NocLogsModal.jsx:190` e `arena.email_contato` em `dashboard/page.jsx:758`.

---

### `FRONT-11` — `MÉDIO` — Race conditions e erros silenciados na Moderação/Métricas do `/dashboard` e polling duplicado em `NocLogsModal` / `NocFleetModal`
- **Arquivo e Linhas Exatas:** `src/app/dashboard/page.jsx:164-202, 486-565`; `src/app/admin/components/NocLogsModal.jsx:51-139`; `src/app/admin/components/NocFleetModal.jsx:42-123`.
- **Evidência Técnica:** Trocar rapidamente períodos ou quadras no `/dashboard` não descarta respostas antigas (sem `requestId`/`AbortController`), e falhas de rede em `carregarReplaysDaQuadra` (`linha 557`) mostram silenciosamente `"Nenhum replay encontrado neste período"`. `NocLogsModal` e `NocFleetModal` replicam o mesmo bug de `onVisibilityChange` de `/jogada` (reagendamento paralelo com `fetch` em voo e `setState` pós-unmount).
- **Impacto Real em Quadra:** Gestor em 4G visualiza métricas/vídeos trocados ao alternar quadras; operadores NOC geram loops paralelos de polling.
- **Sugestão Objetiva de Correção:** Usar `reqIdRef` + `AbortController` em `carregarMetricas` e `carregarReplaysDaQuadra`, adicionar estado de erro com retry na moderação e corrigir o guard de visibilidade/in-flight nos dois modais NOC.

---

### `FRONT-12` — `MÉDIO` — `AppHeader` duplica query de papel no `INITIAL_SESSION` e `alternarFavorito` em `/jogada` carece de trava de concorrência
- **Arquivo e Linhas Exatas:** `src/components/AppHeader.jsx:69-80`; `src/app/jogada/page.jsx:166-220`.
- **Evidência Técnica:** `AppHeader.jsx` executa `supabase.auth.getUser()` (`linha 70`) e imediatamente recebe `INITIAL_SESSION` em `onAuthStateChange` (`linhas 78-80`) usando `session?.user`, disparando `carregarPapel` duas vezes no primeiro load. Em `jogada/page.jsx:166-220`, `alternarFavorito` não possui trava de estado em andamento (`salvandoFavorito`), permitindo que toques duplos em 4G lento executem fora de ordem e dupliquem entradas em `localStorage`.
- **Impacto Real em Quadra:** Consultas redundantes em 4G em toda navegação e estado inconsistente no botão "Salvar no Perfil".
- **Sugestão Objetiva de Correção:** Ignorar `_event === 'INITIAL_SESSION'` em `AppHeader.jsx` (validando via `getUser()` quando necessário); adicionar lock `salvandoFavorito` em `alternarFavorito` e usar helpers deduplicados de `src/lib/storage.js`.

---

## 6. Achados Detalhados — Severidade `MELHORIA`

### `EDGE-13` — `MELHORIA` — Deduplicação de `HOST_SCOPED_ACTIONS` por `cmd_id` não cobre comandos distintos para canais irmãos do mesmo Pi
- **Arquivo e Linhas Exatas:** `scripts/totem/totem_fox.py:88, 1368-1382`; `src/app/api/totem/heartbeat/route.js:220-244`.
- **Evidência Técnica:** `totem_fox.py` deduplica ações de host (`update_totem`, `reboot`, `restart_service`, `reconnect_wifi`) apenas por `cmd_id in self.comandos_host_executados` (`linha 1372`), mas canais irmãos do mesmo Pi recebem UUIDs distintos se disparados individualmente pelo NOC. O 1º canal reinicia o serviço/host enquanto o 2º fica preso em `running` ou dispara um 2º reboot ao voltar.
- **Impacto Real em Quadra:** Comandos administrativos simultâneos em canais do mesmo Pi causam reinicializações consecutivas ou status preso em `running` no NOC.
- **Sugestão Objetiva de Correção:** Deduplicar também por `(action, janela_segundos)` no `TotemSupervisor` respondendo `completed` aos canais irmãos na mesma janela.

---

### `BACK-15` — `MELHORIA` — `AUD-14`: Hardening Operacional e de Container do `video-worker`
- **Arquivo e Linhas Exatas:** `video-worker/Dockerfile:10`; `video-worker/docker-compose.yml:1-20`; `video-worker/src/index.js:51-52, 169-179`; `video-worker/src/processor.js:125`; `video-worker/src/validator.js:11, 77`.
- **Evidência Técnica:** `Dockerfile:10` usa `npm install --omit=dev` (não determinístico); `docker-compose.yml` omite `cap_drop: [ALL]`, `no-new-privileges`, `mem_limit`, `cpus`, `pids_limit` e `stop_grace_period`; `/health` falha aberto sem `HEALTH_TOKEN` (`index.js:51-52`); `shutdown()` aguarda `activeJobs` sem timeout; não há limpeza de diretórios `fox-export-*` órfãos em `os.tmpdir()` no boot; e `execFileAsync` usa `maxBuffer` padrão de `1 MB`.
- **Impacto Real em Quadra:** Crashes/OOM acumulam MP4s órfãos em `/tmp` até lotar o disco da VPS; falta de cgroups permite um job pesado degradar todo o servidor.
- **Sugestão Objetiva de Correção:** Trocar para `npm ci --omit=dev`, endurecer `docker-compose.yml` com cgroups/capabilities/`stop_grace_period: 60s`, limpar `fox-export-*` no startup de `index.js`, exigir `HEALTH_TOKEN` quando `HEALTH_HOST !== '127.0.0.1'` e configurar `maxBuffer: 10 * 1024 * 1024`.

---

### `FRONT-13` — `MELHORIA` — `ReplayThumbnail` sem retry pós-4G, ausência de `error.jsx`, `localStorage` sem validação e monkey-patch de `history.pushState`
- **Arquivo e Linhas Exatas:** `src/components/ReplayThumbnail.jsx:15-30`; `src/app/jogada/page.jsx:158, 169, 250`; `src/app/perfil/page.jsx:154-155, 289, 520, 525`; `src/components/NavigationProgress.jsx:97-113`; `src/app/{entrar,redefinir-senha,ativar}/page.jsx`.
- **Evidência Técnica:** `ReplayThumbnail.jsx:27` grava erro permanentemente em `urlComErro` sem retry ao recuperar rede (`online`). `/jogada` e `/perfil` fazem `JSON.parse(localStorage)` direto sem validar `Array.isArray`/`isValidUuid` (e `perfil/page.jsx:520` monta `/jogada?id=${lance.id}` sem `encodeURIComponent`). Faltam Error Boundaries (`error.jsx`) em `/jogada` e `/arena/[arenaId]`, timers de redirect não são limpos no unmount e `NavigationProgress.jsx:97-113` aplica monkey-patch em `window.history.pushState`.
- **Impacto Real em Quadra:** Miniaturas permanecem quebradas após micro-oscilação 4G e qualquer erro inesperado no player derruba toda a tela sem opção de recuperação.
- **Sugestão Objetiva de Correção:** Adicionar 1 retry no evento `online` em `ReplayThumbnail`, criar `error.jsx` em `/jogada` e `/arena/[arenaId]`, migrar leituras de `localStorage` para `src/lib/storage.js` e limpar timers de redirect no unmount.

---

## 7. Controles Verificados e Conformes (Sem Falsos Positivos)

Os controles abaixo foram inspecionados diretamente no código atual e **estão bem implementados** (não exigem retrabalho):

- **Sessão no Servidor (`AUD-08`):** 0 ocorrências de `getSession()` em todo `src/`. `src/proxy.js`, `src/lib/supabase/proxy.js` e `src/lib/adminRouteAuth.js` validam sempre com `supabase.auth.getUser()` e checam `app_metadata.role === 'super_admin'`.
- **XSS e JSON-LD:** `display.html` usa `.textContent` para todos os campos dinâmicos de `/status.json` e valida `accent_color` por regex; no Next.js, `dangerouslySetInnerHTML` ocorre apenas em JSON-LD estático com escape `.replace(/</g, '\\u003c')`.
- **Servidor Local do Kiosk e SRI:** Bind estrito em `127.0.0.1:8080` com allowlist de 3 rotas sem path traversal; `status.json` não expõe `token_autenticacao` nem `rtsp_url`; SRI SHA-512 de `qrcode.min.js` validado tanto no `install_totem.sh` quanto no fallback de `display.html`.
- **Drenagem de `stderr` FFmpeg & Arduino:** `_consumir_stderr_ffmpeg` lê continuamente o pipe em thread daemon (evitando deadlock de 64 KB) e sanitiza credenciais RTSP; `arduino_botao_fox.ino` trata rollover de `millis()` com aritmética unsigned segura; `totem_fox.py` protege cada canal com `lock_disparo` + `time.monotonic()` + cooldown de 20s.
- **Hardening Base do Pi & Permissões:** `foxreplay.service` usa `NoNewPrivileges=true` e `KillMode=control-group`; `install_totem.sh` desativa `dphys-swapfile`, protege `/etc/foxreplay` (`700`) e `config.json`/`totem.env` (`600`), e `salvar_config` cria `.tmp` já com `0o600`.
- **Integridade de Migrations & Deps do Worker:** `008`–`012` protegem `claim_next_video_job`, `admin_buscar_usuario_por_email`, `incrementar_visualizacao` e `incrementar_download`; `video-worker` roda como `USER node` não-root em `127.0.0.1` e apresenta `0` vulnerabilidades no `npm audit`.

---

## 8. Roadmap Sugerido de Remediação (Próxima Etapa)

1. **Onda 1 — Estabilidade de Quadra & Exposição Crítica (`CRÍTICO` / P0):**
   - `EDGE-01` + `EDGE-02` (buffer sequencial `unlink` sem `segment_wrap` + staging atômico `.part` na fila offline)
   - `EDGE-03` (rollback automático de OTA + `fsync` + assinatura Ed25519)
   - `BACK-01` + `BACK-02` + `BACK-03` + `BACK-04` (separar bucket R2 privado vs público, tornar `video_size_bytes` obrigatório + cleanup em `422`, revogar RLS `anon` em `replay_exports`/`arena_branding_versions` e bloquear `arenas.ativa = false`)
   - `FRONT-01` + `FRONT-02` (corrigir fluxo "Salvar na Galeria" iOS Safari com gesto fresco / Web Share API e corrigir stacking context do fullscreen no iOS)
2. **Onda 2 — Resiliência 4G, Hardening de Infra & AppSec (`ALTO` / P1):**
   - `EDGE-04`..`EDGE-08` (watchdog resiliente, proteção da `upload_queue`, `wait()` pós-`kill()`, cota de `quarentena/` + `journald` volátil, supervisão Chromium/DPMS/fallback QR)
   - `BACK-05` + `BACK-06` + `BACK-07` (pré-rate-limit por IP antes da auth, hardening FFmpeg + fix de loop em `claim_next_video_job`, exclusão garantida R2/LGPD)
   - `FRONT-03`..`FRONT-07` (alinhamento comercial de patrocinadores, correção do polling 4G, estados de erro em `/arena`, hardening de `sanitizarRedirect` e validação de `<Image>`)
3. **Onda 3 — Defesa em Profundidade & Polimento (`MÉDIO` e `MELHORIA` / P2):**
   - `BACK-08`..`BACK-15`, `EDGE-09`..`EDGE-13`, `FRONT-08`..`FRONT-13`.
