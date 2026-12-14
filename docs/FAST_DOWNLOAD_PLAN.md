# Fox Replay — Plano de Execução: Download Instantâneo (`FAST_DOWNLOAD_PLAN`)

- **Data:** 2026-12-14
- **Escopo:** Eliminar (ou reduzir a sub-segundo no caso médio) o tempo de espera percebido pelo atleta ao clicar em **"Baixar Replay"** na tela `/jogada`, **sem adicionar qualquer carga de CPU, memória, disco, rede ou latência no Raspberry Pi (`scripts/totem/totem_fox.py`)**.
- **Stack Alvo:**
  - **Web App / APIs:** Next.js `^16.4.6` (App Router, `after()` de `next/server`), React `19.2.4`, `@supabase/supabase-js` `^2.106.2`, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` `^3.1182.0`.
  - **Banco / Fila:** PostgreSQL / Supabase (`supabase/migrations/014_fast_download_priority_queue.sql`).
  - **Video Worker:** `video-worker/` (Node.js `>=22.0.0`, ESM, FFmpeg, `sharp` `^0.35.6`).
  - **Hardware Edge (`FoxPi`):** **INTACTO — zero alterações em `scripts/totem/totem_fox.py` ou `display.html`.**

---

## 1. Diagnóstico do Baseline Atual (Fatos Verificados no Código)

1. **Pré-renderização ausente:** `POST /api/totem/replays` publica o replay (`status = 'ready'`) sem enfileirar exportação. Toda a janela natural entre o aperto do botão e a leitura do QR Code + visualização do lance (~15s a 60s) fica ociosa.
2. **Cache de overlay já existe parcialmente:**
   - No fluxo V6 principal, `src/lib/brandingService.js` (`ensureArenaBrandingVersion`) já pré-compõe o PNG `1080x1920` (escudo Fox + logo/nome da arena) uma única vez por versão em `arena_branding_versions` e salva no R2 (`overlays/{arenaId}/v{n}_{hash}.png`).
   - `video-worker/src/storage.js` (`downloadOverlayCached`) já faz cache em disco por 24h, porém escreve de forma não atômica (risco de leitura parcial com `WORKER_CONCURRENCY > 1`) e copia o arquivo via `fs.copyFile` em todo job.
   - `video-worker/src/branding.js` (usado no fallback sem `overlay_key`) também cacheia em disco (1h), mas gera `720x1280` fixo (forçando upscale no FFmpeg) e usa hash apenas de `arenaNome|arenaLogoUrl`, ignorando `arenaId`, `quadraId`, resolução e `patrocinadores`.
3. **FFmpeg (`video-worker/src/processor.js`):**
   - **Já utiliza `-preset superfast`**, `-crf 22` e `-movflags +faststart`. *Atenção:* trocar `superfast` por `veryfast` tornaria a codificação **mais lenta** em CPU (~30–60%). O correto é **manter `-preset superfast`** e ajustar `-crf 23` + otimizações estruturais.
   - **Re-encoding de áudio desnecessário:** `totem_fox.py` já captura o áudio em `AAC 44100 Hz 128k`, mas `processor.js` recodifica (`-c:a aac -ar 44100 -b:a 128k`) em todo export. Usar `-c:a copy` quando `inputMeta.audioCodec === 'aac'` elimina 100% do CPU de áudio.
   - **Scale antes de Crop (3,16× pixels extras):** em entradas 16:9 (`1920x1080`), `scale=1080:1920:force_original_aspect_ratio=increase` escala primeiro para `3414x1920` (6,55M px) para depois cortar para `1080x1920` (2,07M px). Inverter para **crop antes de scale** reduz o processamento de pixels em ~3×.
   - **Validação pós-encode (`validator.js`):** decodifica 3 segundos completos (`-t 3`) além do `ffprobe`, adicionando ~0,5–1,2s evitáveis.
4. **Latência de fila, polling e entrega:**
   - `video-worker/src/index.js` usa `POLL_INTERVAL_MS = 2000` ms (0–2s de espera ociosa; média ~1s) e `WORKER_CONCURRENCY = 1`.
   - `src/app/jogada/page.jsx` faz polling com backoff `1200ms -> 2000ms -> 3500ms -> 5000ms` e **dispara `dispararDownload()` automaticamente** sempre que `exportState.status` transita para `ready` — o que causaria downloads indesejados (e bloqueio de gesto no iOS Safari) caso o pré-render termine enquanto o atleta apenas assiste ao vídeo.
   - `GET /api/replays/[replayId]/download` já entrega via **302 Redirect direto para URL assinada do R2** (`ResponseContentDisposition: attachment`), sem proxy nem buffer em memória; apenas aguarda sincronamente `incrementar_download` antes do redirect (~80–200ms evitáveis com `after()`).

---

## 2. Regras Invariantes para o Executor

1. **Migrações SQL (`AGENTS.md` / AUD-13):** Nunca editar `001`..`013` nem `legacy/`. Toda alteração de banco deve ir em `supabase/migrations/014_fast_download_priority_queue.sql` (100% idempotente) e ser registrada em `supabase/migrations/README.md`.
2. **Funções `SECURITY DEFINER` (AUD-01/12):** Declarar `SET search_path = public` e explicitar `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ... TO service_role`.
3. **Isolamento Total do Raspberry Pi (`FoxPi`):** Não modificar `scripts/totem/totem_fox.py`, `display.html` ou `install_totem.sh`. Manter contrato de requisição e resposta (`201 Created`) de `POST /api/totem/replays` 100% retrocompatível.
4. **SSRF, Uploads e Dados Privados (AUD-02/03/04/07):** Preservar allowlist de origem, `redirect: 'error'`, validação MIME e limite de `5 MB` em `video-worker/src/branding.js`; nunca expor `raw_key` ou `raw_video_url` em respostas públicas.
5. **Verificação Obrigatória:**
   - Após mudanças em `src/`: rodar `npm run lint` e `npm run build`.
   - Após mudanças em `video-worker/`: rodar `node --check` em todos os arquivos alterados de `video-worker/src/`.

---

## 3. Matriz de Tarefas Atômicas

| ID | Bloco | Prioridade | Escopo | Dependências |
| :--- | :--- | :---: | :--- | :--- |
| `TASK-01` | Banco SQL | `P0` | Fila priorizada em `video_jobs` (`014_fast_download_priority_queue.sql`) + `README.md` | Nenhuma |
| `TASK-02` | Backend Core | `P0` | Módulo compartilhado `src/lib/exportQueue.js` (idempotência, promoção de prioridade, backpressure e kill-switch) | `TASK-01` |
| `TASK-03` | Backend APIs | `P0` | Pré-render não bloqueante via `after()` em `/api/totem/replays`, fast-path em `/export` e redirect instantâneo em `/download` | `TASK-02` |
| `TASK-04` | Video Worker | `P1` | Otimização FFmpeg (`-c:a copy` AAC, crop-before-scale, `superfast` + `crf 23`, `-threads`), cache atômico de overlay e validação `-t 1` | Nenhuma |
| `TASK-05` | Video Worker | `P1` | Redução de `POLL_INTERVAL_MS` para `500ms`, stagger entre slots, env vars no `Dockerfile` e telemetria por etapa | `TASK-01`, `TASK-04` |
| `TASK-06` | Frontend UX | `P1` | Separação entre pré-render em segundo plano e intenção de download + polling rápido em `src/app/jogada/page.jsx` | `TASK-03` |

---

## 4. Especificação Atômica das Tarefas

### `TASK-01` — Fila Priorizada no Banco de Dados (`014_fast_download_priority_queue.sql`)
- **Prioridade:** `P0`
- **Arquivos exatos:**
  - Criar: `supabase/migrations/014_fast_download_priority_queue.sql`
  - Modificar: `supabase/migrations/README.md`
- **Especificação técnica objetiva:**
  1. Adicionar de forma idempotente em `public.video_jobs`:
     - `priority SMALLINT NOT NULL DEFAULT 10` (escala: `10` = `prerender`, `100` = `manual`).
     - `trigger_source TEXT NOT NULL DEFAULT 'manual'` com constraint `chk_video_jobs_trigger_source` (`CHECK (trigger_source IN ('prerender', 'manual'))`, criada via bloco `DO $$ ... IF NOT EXISTS (...) $$` para idempotência).
  2. Criar índice parcial de fila priorizada:
     ```sql
     CREATE INDEX IF NOT EXISTS idx_video_jobs_priority_pending
       ON public.video_jobs (priority DESC, criado_em ASC)
       WHERE status IN ('pending', 'processing');
     ```
  3. Atualizar a RPC `public.claim_next_video_job(p_worker_id TEXT, p_lock_timeout_seconds INTEGER DEFAULT 180)` mantendo exatamente a mesma assinatura e retorno (`SETOF public.video_jobs`), alterando a ordenação para:
     ```sql
     ORDER BY priority DESC, criado_em ASC
     FOR UPDATE SKIP LOCKED
     LIMIT 1;
     ```
  4. Declarar `SECURITY DEFINER`, `SET search_path = public`, `REVOKE ALL ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;` e `GRANT EXECUTE ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) TO service_role;`.
  5. Documentar a item `14. 014_fast_download_priority_queue.sql` em `supabase/migrations/README.md`.
- **Critérios de aceite verificáveis:**
  - Script SQL é 100% idempotente (execução dupla sem erro).
  - Contém `SET search_path = public`, `REVOKE ALL` e `GRANT EXECUTE ... TO service_role`.
  - Um job `pending` com `priority = 100` criado depois de um job `pending` com `priority = 10` é retornado primeiro por `claim_next_video_job`.
  - Nenhuma migração `001`..`013` foi alterada.

---

### `TASK-02` — Serviço Compartilhado de Fila de Exportação (`src/lib/exportQueue.js`)
- **Prioridade:** `P0`
- **Arquivos exatos:**
  - Criar: `src/lib/exportQueue.js`
- **Especificação técnica objetiva:**
  1. Centralizar constantes:
     - `DEFAULT_EXPORT_PROFILE = 'reels_1080x1920'`
     - `ALLOWED_EXPORT_PROFILES = new Set([DEFAULT_EXPORT_PROFILE])`
     - `EXPORT_PRIORITY = { PRERENDER: 10, MANUAL: 100 }`
     - `isAutoPrerenderEnabled()`: retorna `process.env.ENABLE_AUTO_PRERENDER !== 'false'` (kill-switch operacional sem redeploy).
     - `getAutoPrerenderMaxPending()`: lê `process.env.AUTO_PRERENDER_MAX_PENDING`, padrão `20` (clamp entre `1` e `200`).
  2. Exportar `enqueueReplayExport({ supabaseAdmin, replayId, quadraId, arenaId, r2Key, brandingVersionId, overlayKey, brandingSnapshot, exportProfile = DEFAULT_EXPORT_PROFILE, priority = EXPORT_PRIORITY.MANUAL, triggerSource = 'manual', verifyReadyInR2 = true })`:
     - Consulta `replay_exports` por `(replay_id, branding_version_id [ou IS NULL], export_profile)`.
     - Se `status === 'ready'` e `output_key`:
       - Se `verifyReadyInR2` for `false`, ou se `updated_at` for mais recente que 24h, retorna `{ exportId, status: 'ready', reused: true, downloadUrl }` imediatamente sem `headR2Object`.
       - Se mais antigo que 24h (ex.: lance favoritado) e `verifyReadyInR2` for `true`, valida com `headR2Object(output_key)`; se existir, retorna `ready`; se não existir, cai no reset para `pending`.
     - Se `status === 'pending'`:
       - Se `priority === EXPORT_PRIORITY.MANUAL`, promove o job associado em `video_jobs`:
         `UPDATE video_jobs SET priority = 100, trigger_source = 'manual', proxima_tentativa_em = LEAST(proxima_tentativa_em, NOW()), updated_at = NOW() WHERE export_id = $1 AND status = 'pending'` (com fallback silencioso caso `42703` — migration 014 ainda não aplicada).
       - Retorna `{ exportId, jobId, status: 'pending', reused: true, promoted: Boolean(...) }`.
     - Se `status === 'processing'`: retorna `{ exportId, jobId, status: 'processing', reused: true }`.
     - Se `status === 'failed'`:
       - Se `triggerSource === 'prerender'`, **não** sobrescreve falha nem reprocessa em loop; apenas retorna `{ exportId, status: 'failed', reused: true }`.
       - Se `triggerSource === 'manual'`, reseta `replay_exports` para `pending` e reativa `video_jobs` com `priority = 100`, `trigger_source = 'manual'`, `tentativas = 0`, `attempts = 0`.
     - Se não existir `replay_exports`, insere com tratamento de colisão `23505` (reconsulta e retorna registro vencedor, promovendo prioridade se `manual` e `pending`).
     - Insere (ou reativa) o registro em `video_jobs` com `output_key = exports/${quadraId}/${replayId}_${exportProfile}.mp4`, `priority`, `trigger_source` e fallback seguro caso a coluna `priority`/`trigger_source` retorne erro `42703` (compatibilidade durante rollout antes da migration 014).
  3. Exportar `enqueueAutoPrerender({ supabaseAdmin, replayId, quadraId, arenaId, r2Key, brandingVersionId, overlayKey, brandingSnapshot })`:
     - Sai imediatamente (`{ skipped: true, reason }`) se `!isAutoPrerenderEnabled()`, `!isR2Configured()` ou `!r2Key`.
     - **Controle de backpressure:** conta jobs em `video_jobs` com `.in('status', ['pending', 'processing'])` usando `{ count: 'exact', head: true }`. Se `count >= getAutoPrerenderMaxPending()`, retorna `{ skipped: true, reason: 'queue_backpressure', pendingCount: count }` (degradação graciosa para sob demanda).
     - Caso contrário, chama `enqueueReplayExport` com `priority: EXPORT_PRIORITY.PRERENDER`, `triggerSource: 'prerender'`, `verifyReadyInR2: false`.
     - Envolve toda a execução em `try/catch`, registrando apenas `console.warn` em caso de falha para nunca propagar exceção.
- **Critérios de aceite verificáveis:**
  - Nenhuma duplicidade possível em `replay_exports` ou `video_jobs` sob requisições concorrentes (tratamento de `23505`).
  - Promoção de prioridade (`10 -> 100`) ocorre quando `manual` encontra job `pending`.
  - Fallback para bancos sem `014` aplicada não lança erro `500`.
  - `npm run lint` e `npm run build` passam com exit code `0`.

---

### `TASK-03` — Pré-Render Não Bloqueante no Totem + Fast-Path em `/export` e `/download`
- **Prioridade:** `P0`
- **Arquivos exatos:**
  - Modificar: `src/app/api/totem/replays/route.js`
  - Modificar: `src/app/api/replays/[replayId]/export/route.js`
  - Modificar: `src/app/api/replays/[replayId]/download/route.js`
- **Especificação técnica objetiva:**
  1. **`src/app/api/totem/replays/route.js`:**
     - Importar `after` de `next/server` e `enqueueAutoPrerender` de `@/lib/exportQueue`.
     - Guardar `overlayKey = versionRow?.overlay_key || null` ao chamar `ensureArenaBrandingVersion` (sem query extra).
     - Após o `INSERT` em `replays` suceder e **antes** de `return NextResponse.json(data, { status: 201 })`, agendar via `after()`:
       ```js
       if (data?.id && rawKey) {
         after(async () => {
           await enqueueAutoPrerender({
             supabaseAdmin,
             replayId: data.id,
             quadraId: dispositivo.quadra_id,
             arenaId,
             r2Key: rawKey,
             brandingVersionId,
             overlayKey,
             brandingSnapshot,
           });
         });
       }
       ```
     - Manter o JSON de resposta `201` e todos os status codes/validações rigorosamente idênticos aos atuais.
  2. **`src/app/api/replays/[replayId]/export/route.js`:**
     - Refatorar `POST` para usar `DEFAULT_EXPORT_PROFILE`, `ALLOWED_EXPORT_PROFILES`, `EXPORT_PRIORITY` e `enqueueReplayExport` de `@/lib/exportQueue`.
     - **Fast-path de consulta:** verificar `replay_exports` (ou delegar ao `enqueueReplayExport`) **antes** de chamar `headR2Object(r2Key)`. Executar `headR2Object(r2Key)` apenas quando realmente for necessário criar/reenfileirar um novo job (economizando ~100–250ms de roundtrip R2 quando o export já está `ready`, `pending` ou `processing`).
     - Ao chamar `enqueueReplayExport`, passar `priority: EXPORT_PRIORITY.MANUAL` e `triggerSource: 'manual'`, garantindo promoção imediata na fila caso o pré-render ainda esteja `pending`.
     - Manter o rate limit (`20/min` no `POST`, `90/min` no `GET`) e a validação estrita de `export_profile`.
  3. **`src/app/api/replays/[replayId]/download/route.js`:**
     - Importar `after` de `next/server`.
     - Em vez de `await registrarDownloadServidor()` bloquear o `NextResponse.redirect(signedUrl, 302)`, chamar `after(() => registrarDownloadServidor())` imediatamente antes de retornar o redirect `302` (para todos os caminhos de redirect: R2 export, R2 legado, Supabase Storage legado).
     - Confirmar que `createR2SignedDownloadUrl` continua enviando `ResponseContentDisposition: attachment; filename="..."` e `ResponseContentType: video/mp4` diretamente do R2 sem proxy.
- **Critérios de aceite verificáveis:**
  - `POST /api/totem/replays` responde `201` com o mesmo contrato JSON e dispara pré-render apenas após flush da resposta (`after()`).
  - `POST /api/replays/[replayId]/export` retorna `200` instantâneo (`reused: true`, `status: 'ready'`) sem `headR2Object` quando pré-render já concluiu nas últimas 24h, e promove job `pending` para `priority = 100`.
  - `GET /api/replays/[replayId]/download` retorna `302` direto para o R2 sem aguardar o RPC `incrementar_download`.
  - `npm run lint` e `npm run build` concluem com exit code `0`.

---

### `TASK-04` — Otimização do Pipeline FFmpeg, Cache Atômico de Overlay e Validação no `video-worker`
- **Prioridade:** `P1`
- **Arquivos exatos:**
  - Modificar: `video-worker/src/processor.js`
  - Modificar: `video-worker/src/storage.js`
  - Modificar: `video-worker/src/branding.js`
  - Modificar: `video-worker/src/validator.js`
  - Modificar: `video-worker/src/worker.js`
- **Especificação técnica objetiva:**
  1. **`video-worker/src/processor.js`:**
     - Ler configurações via ambiente com defaults seguros:
       - `FFMPEG_PRESET` (allowlist: `'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast'`, padrão **`'superfast'`** — não rebaixar para `veryfast` por padrão).
       - `FFMPEG_CRF` (inteiro entre `18` e `28`, padrão **`23`**).
       - `FFMPEG_THREADS`: se definido e válido (`>= 0`), usa o valor; caso contrário, usa `0` quando `WORKER_CONCURRENCY <= 1`, ou `Math.max(1, Math.floor(os.cpus().length / WORKER_CONCURRENCY))` quando `WORKER_CONCURRENCY > 1`.
     - **Crop antes de scale (redução de ~3× em pixels para 16:9):**
       - Se `inputMeta.width === width && inputMeta.height === height`, usar `[0:v]setsar=1[bg]` (sem crop nem scale).
       - Caso contrário, usar `[0:v]crop='min(iw,ih*${width}/${height})':'min(ih,iw*${height}/${width})',scale=${width}:${height}:flags=bilinear,setsar=1[bg]`.
     - **Overlay sem scale redundante:** aceitar parâmetro opcional `overlayMatchesTarget = false` (ou inspecionar dimensões com `sharp(overlayPath).metadata()`). Se o PNG já tiver exatamente `width x height`, usar `[bg][1:v]overlay=0:0:format=auto[vout]`; caso contrário, manter `[1:v]scale=${width}:${height}:flags=bilinear[ov];[bg][ov]overlay=0:0:format=auto[vout]`.
     - **Audio copy seguro:**
       - Se `inputMeta.hasAudio && inputMeta.audioCodec === 'aac'`: `args.push('-map', '0:a:0', '-c:a', 'copy')`.
       - Else se `inputMeta.hasAudio`: `args.push('-map', '0:a:0', '-c:a', 'aac', '-ar', '44100', '-b:a', '128k')`.
       - Else: `args.push('-an')`.
     - Manter compatibilidade iOS/Android/Safari: `-c:v libx264`, `-profile:v high`, `-level 4.1`, `-pix_fmt yuv420p`, `-r 30`, `-fps_mode cfr`, `-g 60`, `-keyint_min 60`, `-sc_threshold 0`, `-maxrate 4500k`, `-bufsize 9000k`, `-movflags +faststart`, `-threads <valor>`.
  2. **`video-worker/src/storage.js`:**
     - Atualizar `downloadOverlayCached(overlayKey, destFilePath = null)`:
       - Em caso de cache miss, baixar para arquivo temporário único (`${cacheFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`), validar tamanho > 100 bytes e publicar atomicamente com `fs.rename(tmpFile, cacheFile)` (removendo `.tmp` em erro).
       - Se `destFilePath` for informado, copiar para `destFilePath` e retornar `true` (retrocompatível); se omitido (`null`), retornar diretamente o caminho `cacheFile` (evitando `fs.copyFile` em todo job).
  3. **`video-worker/src/branding.js`:**
     - Atualizar `generateBrandingOverlays(brandingSnapshot, workDir, { arenaId = null, quadraId = null, width = 1080, height = 1920 } = {})`:
       - Escalar layout proporcionalmente às dimensões `width x height` (padrão `1080x1920`, evitando upscale no FFmpeg).
       - Gerar hash determinístico SHA-256 sobre JSON canônico de `{ arenaId, quadraId, width, height, arenaNome, arenaLogoUrl, patrocinadores }` (lista de patrocinadores ativos normalizada).
       - Escrever o PNG composto em arquivo temporário dentro de `CACHE_DIR` e publicar atomicamente via `fs.rename` para `cachedOverlayPath`, retornando `[cachedOverlayPath]` diretamente em cache hit/miss (sem re-executar `sharp` e sem cópia extra para `workDir`).
       - Preservar integralmente `isAllowedBrandingImageUrl`, `redirect: 'error'`, validação MIME e limite `MAX_IMAGE_BYTES` (`5 MB`).
  4. **`video-worker/src/validator.js`:**
     - Alterar o teste de decodificação na linha 79 de `'-t', '3'` para `'-t', '1'` (decodifica 30 quadros em ~200–350ms em vez de 90 quadros), mantendo todas as verificações `ffprobe` (`h264`, `yuv420p`, dimensões exatas, `duration >= 2.0`, `rFrameRate === '30/1'`).
  5. **`video-worker/src/worker.js`:**
     - Usar `downloadOverlayCached(overlayKey)` sem `destFilePath` (recebendo o caminho em cache diretamente) e passar `{ arenaId: job.arena_id, quadraId: job.quadra_id, width, height }` no fallback `generateBrandingOverlays`.
     - Garantir que `finally` remova apenas `workDir` (nunca o arquivo no diretório de cache compartilhado).
     - Medir e logar tempos individuais em ms (`downloadMs`, `overlayMs`, `ffmpegMs`, `validateMs`, `uploadMs`, `durationMs`, `priority: job.priority ?? null`, `triggerSource: job.trigger_source ?? null`, `overlayCacheHit`).
- **Critérios de aceite verificáveis:**
  - `node --check` passa sem erros em `processor.js`, `storage.js`, `branding.js`, `validator.js` e `worker.js`.
  - Para vídeo bruto com áudio `aac`, o comando FFmpeg gerado usa `-c:a copy`; para vídeo sem áudio usa `-an`; para outro codec de áudio usa `-c:a aac -ar 44100 -b:a 128k`.
  - Para entrada `1920x1080` e saída `1080x1920`, o filtro executa `crop` antes de `scale`.
  - O arquivo exportado passa integralmente por `validateFinalMp4` (`h264`, `yuv420p`, `1080x1920`, `30/1` CFR, `+faststart`).
  - Logs estruturados exibem breakdown de tempo por etapa (`downloadMs`, `overlayMs`, `ffmpegMs`, `validateMs`, `uploadMs`).

---

### `TASK-05` — Redução de Latência Ociosa da Fila e Concorrência Segura no `video-worker`
- **Prioridade:** `P1`
- **Arquivos exatos:**
  - Modificar: `video-worker/src/index.js`
  - Modificar: `video-worker/Dockerfile`
- **Especificação técnica objetiva:**
  1. **`video-worker/src/index.js`:**
     - Alterar default de `POLL_INTERVAL_MS` de `'2000'` para `'500'` e piso de `Math.max(500, ...)` para `Math.max(250, ...)`.
     - No início de `workerSlot(slotIndex)`, quando `WORKER_CONCURRENCY > 1`, aplicar atraso inicial de stagger (`await sleep(Math.floor(((slotIndex - 1) * POLL_INTERVAL_MS) / WORKER_CONCURRENCY))`) para evitar rajadas sincronizadas no Postgres.
     - Adicionar no objeto `metrics` e no JSON de `/health`: `prerenderCompleted`, `manualCompleted` e `pollIntervalMs` (sem expor segredos ou chaves).
  2. **`video-worker/Dockerfile`:**
     - Atualizar `ENV POLL_INTERVAL_MS=500`.
     - Documentar defaults `ENV FFMPEG_PRESET=superfast` e `ENV FFMPEG_CRF=23` (sobrescrevíveis via `.env` do `docker-compose.yml`).
- **Critérios de aceite verificáveis:**
  - `node --check video-worker/src/index.js` conclui com exit code `0`.
  - Log de boot do worker exibe `pollIntervalMs: 500`.
  - Endpoint `/health` retorna `pollIntervalMs`, `prerenderCompleted`, `manualCompleted` mantendo autenticação via `HEALTH_TOKEN`.

---

### `TASK-06` — UX de Pré-Renderização Silenciosa e Polling Acelerado em `/jogada`
- **Prioridade:** `P1`
- **Arquivos exatos:**
  - Modificar: `src/app/jogada/page.jsx`
- **Especificação técnica objetiva:**
  1. **Corrigir disparo indevido de download durante pré-renderização:**
     - Introduzir estado explícito `downloadSolicitado` (boolean, inicial `false`; ativado apenas quando o usuário clica em `baixarVideo()`).
     - Alterar `exportando` (linha 628) de `baixando || exportState?.status === 'pending' || exportState?.status === 'processing'` para `Boolean(baixando || (downloadSolicitado && (exportState?.status === 'pending' || exportState?.status === 'processing')))`.
     - Assim, quando o atleta abre `/jogada` enquanto o pré-render ainda está rodando em background, o botão **"Baixar Replay na Galeria"** permanece **habilitado e clicável** (não travado em spinner).
  2. **Polling em dois modos no `useEffect` (linhas 376–479):**
     - **Modo Ativo (`downloadSolicitado === true`):**
       - Backoff acelerado: `700ms` (ticks 1..6) → `1200ms` (ticks 7..14) → `2000ms` (ticks 15..24) → `3500ms` (até `MAX_TENTATIVAS = 45` ou `120_000 ms`).
       - Ao receber `status === 'ready' && downloadUrl`: chama `dispararDownload(payload.downloadUrl, nomeArquivo)`, limpa `baixando` e `downloadSolicitado`, exibe toast `"Exportação pronta! Download iniciado."`.
     - **Modo Silencioso (`downloadSolicitado === false` e `exportStatus === 'pending' || exportStatus === 'processing'`):**
       - Backoff leve: `2500ms` (ticks 1..6) → `4000ms` (ticks 7..12), máximo `12` ticks (~40s).
       - Ao receber `status === 'ready'`: apenas atualiza `exportState` (o botão muda suavemente para `"Baixar Replay na Galeria (HD)"` sem iniciar download automático nem violar política de gesto do iOS Safari).
       - Em timeout do modo silencioso ou falha, não exibe toast de erro nem bloqueia o botão (o clique manual ainda disparará `POST /export`).
  3. **Fluxo de `baixarVideo()`:**
     - Se `exportState?.status === 'ready' && exportState.downloadUrl`: dispara `dispararDownload(exportState.downloadUrl, nomeArquivo)` **sincronamente dentro do clique** (download imediato, 0 ms de espera de API, 100% compatível com iOS Safari).
     - Caso contrário: define `setDownloadSolicitado(true)` e `setBaixando(true)`, chama `POST /api/replays/${dados.id}/export` (que retorna `ready` imediato ou promove prioridade para `100` se já estava `pending`).
- **Critérios de aceite verificáveis:**
  - Abrir `/jogada` com pré-render `pending`/`processing` mantém botão clicável e **não** inicia download sozinho quando o pré-render termina.
  - Clicar em "Baixar Replay" quando o pré-render já finalizou dispara download imediatamente sem chamar `POST /export`.
  - Clicar em "Baixar Replay" durante pré-render em andamento promove o job e usa polling de `700ms`.
  - `npm run lint` e `npm run build` passam com exit code `0`.

---

## 5. Checklist de Validação Pós-Execução (End-to-End)

1. **Verificações locais obrigatórias:**
   - `npm run lint` → exit code `0`.
   - `npm run build` → exit code `0`.
   - `node --check video-worker/src/index.js video-worker/src/worker.js video-worker/src/processor.js video-worker/src/branding.js video-worker/src/storage.js video-worker/src/validator.js` → exit code `0`.
   - `git diff scripts/totem/` → saída vazia (confirmação absoluta de zero alteração no Raspberry Pi).
2. **Validação em produção / staging (após aplicar `014_fast_download_priority_queue.sql` e redeploy do Web App + `video-worker`):**
   - Pressionar o botão na quadra → confirmar que o QR Code aparece no mesmo tempo de antes e que um job `priority = 10, trigger_source = 'prerender'` entra na fila `video_jobs`.
   - Aguardar ~10s, abrir `/jogada?id=...` e clicar em **"Baixar Replay na Galeria (HD)"** → confirmar que o download inicia imediatamente (`302` → R2) sem spinner de processamento.
   - Simular clique imediato (1s após upload) com fila populada → confirmar que `POST /export` promove o job para `priority = 100` sem criar registro duplicado em `replay_exports` ou `video_jobs`.
   - Consultar logs do `video-worker` e confirmar redução de `ffmpegMs` e `validateMs`, presença de `overlayCacheHit: true` e `-c:a copy` em replays do totem.
