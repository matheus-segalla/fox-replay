# Fox Replay — Plano de Execução Técnica (Auditoria V2)

- **Data da Auditoria:** 2026-12-14
- **Branch / Commit Auditado:** `main` (`e4c3d17`, sincronizada com `fix/security-audit`)
- **Stack Auditada:**
  - **Web App:** Next.js `16.4.6` (App Router, `reactCompiler: true`), React `19.2.4`, Tailwind CSS `^4`, `@supabase/supabase-js` `^2.106.2`, `@supabase/ssr` `^0.12.7`, `@aws-sdk/client-s3` / `@aws-sdk/s3-request-presigner` `^3.1182.0`, `sharp` `^0.35.6`, Upstash Redis REST (`src/lib/rateLimit.js`).
  - **Video Worker:** `video-worker/` (Node.js `>=22.0.0`, ESM, FFmpeg, `sharp` `^0.33.5`, `@aws-sdk/client-s3` `^3.1182.0`, `@supabase/supabase-js` `^2.106.2`).
  - **Edge / Kiosk:** `scripts/totem/totem_fox.py`, `scripts/totem/display.html`, `scripts/totem/install_totem.sh` (Raspberry Pi OS 3B+/4/5).

---

## 1. Baseline — O que JÁ foi mitigado na Auditoria V1 (NÃO duplicar)

O arquivo `SECURITY_AUDIT.md` não está mais presente no workspace, porém o histórico git confirma que o commit `e4c3d17` (`fix(security): aplica correções completas da auditoria (AUD-01 a AUD-29)`) já foi mesclado em `main` (alinhado com `fix/security-audit`). Os itens abaixo já estão implementados e **não devem ser refeitos**:

- **Migrations SQL (`008` a `012`):**
  - `008_security_claim_video_job.sql`: `claim_next_video_job` restrita a `service_role`.
  - `009_security_lote2_storage_rtsp.sql`: limite de `100 MB` e MIME types permitidos no bucket `replays`, índice `idx_totem_logs_criado_em` e validação estrita de URL RTSP em `vincular_totem_por_codigo`.
  - `010_security_lote3_public_views_rls.sql`: criação das views `public_arenas` e `public_replays`, `REVOKE SELECT` de `anon` nas tabelas base `arenas` e `replays`, e bucket `replays` definido como privado.
  - `011_security_lote3_device_tokens.sql`: armazenamento de `token_hash` (SHA-256) e `token_sufixo` em `dispositivos`, limpeza de tokens em texto claro e atualização de `vincular_totem_por_codigo` e `validar_totem`.
  - `012_security_lote4b_rpcs.sql`: RPC `admin_buscar_usuario_por_email` restrita a `service_role` e revogação de `anon`/`authenticated` em `incrementar_visualizacao` e `incrementar_download`.
- **Rate Limiting Upstash (`src/lib/rateLimit.js`):**
  - Janela deslizante em script Lua via Upstash Redis REST com fallback seguro em memória já aplicada em `/api/totem/{pair,heartbeat,upload-url,replays}`, `/api/replays/[replayId]/{playback,export,download}` e `/api/auth/{change-password,forgot-password}`.
- **Edge & Kiosk (`scripts/totem/`):**
  - `totem_fox.py` já realiza bind restrito a `127.0.0.1:8080`, mascara credenciais RTSP (`sanitizar_credenciais_rtsp`), salva `config.json` com permissão `0600` e possui fila offline persistente (`/var/lib/foxreplay/pendentes`, teto 2 GB FIFO, quarentena para HTTP `400`/`422`).
  - `display.html` já prioriza `/qrcode.min.js` local com fallback CDN protegido por SRI (`sha512-...`) e polling sequencial (`pollingEmAndamento`) sem requisições sobrepostas.
  - `install_totem.sh` já removeu `chmod 777`, aplica `NoNewPrivileges=true` em `foxreplay.service` e configura rede isolada `eth0` (`192.168.4.1/24` sem gateway).
- **Frontend, Imagens e Fluxo LGPD Inicial:**
  - `next.config.mjs` já configura `formats: ['image/avif', 'image/webp']`, `remotePatterns`, CSP e HSTS.
  - 100% das imagens em `src/` já utilizam `next/image` (zero tags `<img>` cruas).
  - `Geist` e `Geist_Mono` já carregam via `next/font/google` em `src/app/layout.js`.
  - `/arena/[arenaId]` já pagina replays via `.range()` (12 por página).
  - Fluxo básico de solicitação de exclusão LGPD via WhatsApp já existe em `/jogada` (`JogadaModals.jsx`), `NocLgpdSection.jsx` e `DELETE /api/replays/[replayId]`.

---

## 2. Regras Invariantes para o Executor

1. **Migrações SQL:** Nunca edite migrações já aplicadas (`001`..`012`) nem arquivos em `legacy/`. Toda nova alteração de banco deve ser criada em `supabase/migrations/013_performance_indexes.sql` (100% idempotente) e listada em `supabase/migrations/README.md`.
2. **Funções `SECURITY DEFINER`:** Sempre declarar `SET search_path = public` e explicitar `REVOKE ALL` / `GRANT EXECUTE`.
3. **Sessão no Servidor:** Sempre validar sessão com `supabase.auth.getUser()` (nunca `getSession()`).
4. **Retrocompatibilidade com Totens em Campo:** Não exigir novos headers obrigatórios em URLs pré-assinadas de upload (`PUT` no R2) nem quebrar contratos existentes de `/api/totem/{pair,heartbeat,upload-url,replays}`.
5. **Segredos e Credenciais:** Nunca logar, retornar em JSON ou expor em DOM `token_autenticacao`, `camera_url` com senha crua, nem `raw_video_url`/`raw_key` em consultas públicas `anon`.
6. **Verificação Obrigatória após cada bloco:**
   - Após alterações em `src/`: rodar `npm run lint` e `npm run build`.
   - Após alterações em `scripts/totem/totem_fox.py`: rodar `python -m py_compile scripts/totem/totem_fox.py` (ou `python3 -m py_compile`).
   - Após `TASK-01`: rodar `npm audit` e `npm --prefix video-worker audit`.

---

## 3. Matriz Resumo de Tarefas e Ordem de Execução

| ID | Bloco | Frente | Prioridade | Resumo | Dependências |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `TASK-01` | Bloco 1 | Frente 1 (Dependências) | `P0` | Corrigir vulnerabilidades `npm audit` no Web App e `video-worker` | Nenhuma |
| `TASK-02` | Bloco 1 | Frente 1 (Edge Python) | `P0` | Eliminar TOCTOU em `salvar_config`, mascarar tokens/signatures, timeouts `(connect, read)`, backoff fila offline e `NoNewPrivileges` | Nenhuma |
| `TASK-03` | Bloco 1 | Frente 1 (Kiosk/Pi) | `P0` | Validar SRI no `install_totem.sh`, corrigir retenção "5 dias" em `display.html` e criar `docs/RASPBERRY_HARDENING.md` | Nenhuma |
| `TASK-04` | Bloco 1 | Frente 1 (APIs Next.js) | `P0` | Aplicar rate limiting em `/api/admin/*` e `/api/replays/[replayId]` e sanitizar erros de senha/FFmpeg | Nenhuma |
| `TASK-05` | Bloco 2 | Frente 2 (Banco SQL) | `P1` | Criar `013_performance_indexes.sql` com índices compostos/parciais e atualizar `supabase/migrations/README.md` | Nenhuma |
| `TASK-06` | Bloco 2 | Frente 2 (Queries/SSR) | `P1` | Eliminar `.select('*')` restantes, deduplicar SSR da Arena com `cache()` e paginar moderação no Dashboard | `TASK-04` (mesmo arquivo `arenas/route.js`) |
| `TASK-07` | Bloco 2 | Frente 2 (Cache Redis) | `P1` | Criar `src/lib/redisCache.js` (Upstash TTL curto para arenas/quadras/patrocinadores) com invalidação controlada | `TASK-06` |
| `TASK-08` | Bloco 2 | Frente 2 (Mídia/Frontend) | `P1` | Ajustar `Cache-Control`/Range no R2, `next/font` + `preconnect` dinâmico, fallback em `ReplayThumbnail` e Skeletons estruturais | Nenhuma |
| `TASK-09` | Bloco 3 | Frente 3 (Legal/LGPD) | `P1` | Criar `/termos`, `/privacidade`, `src/lib/legalInfo.js` e incluir no `sitemap.js` | Nenhuma |
| `TASK-10` | Bloco 3 | Frente 3 (Jornada/R2) | `P1` | Expor links legais em toda a jornada, aceite no cadastro, e-mail DPO no modal e criar `docs/LGPD_R2_RETENTION.md` | `TASK-09` |
| `TASK-11` | Bloco 4 | Frente 4 (UX `/jogada`) | `P2` | Aplicar Fitts (`>=48px`), Von Restorff, Hick, Doherty, Pico-e-Fim e bloco transparente de patrocinadores em `/jogada` | `TASK-08`, `TASK-10` |
| `TASK-12` | Bloco 4 | Frente 4 (UX `/arena`) | `P2` | Aplicar Fitts (`>=48px` mobile) nos filtros/paginação e micro-interações `cardReveal` com stagger sutil em `/arena/[arenaId]` | `TASK-08`, `TASK-10` |

---

## 4. Especificação Atômica das Tarefas

### BLOCO 1 — Frente 1: Hardening de Edge, Rede e Dependências (`P0`)

#### `TASK-01` — Correção de vulnerabilidades `npm audit` (Web App + Video Worker)
- **Prioridade:** `P0`
- **Frente:** Frente 1 (Dependências)
- **Arquivos exatos:**
  - Modificar: `package.json`, `package-lock.json`, `video-worker/package.json`, `video-worker/package-lock.json`
- **Especificação técnica objetiva:**
  1. Na raiz do repositório, executar `npm audit fix` para resolver `cross-spawn` (`7.0.0 - 7.1.0`, severidade **CRITICAL**: GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) e `minimatch` (`11.0.6 - 11.0.9`, severidade **LOW**: GHSA-3924-r96c-gp9w).
  2. Em `video-worker/package.json`, atualizar a dependência `"sharp": "^0.33.5"` para `"sharp": "^0.35.6"` (mesma versão já utilizada no Web App) e executar `npm --prefix video-worker install` para corrigir as vulnerabilidades **HIGH** herdadas de `libvips`, `libheif` e `librsvg` (GHSA-f88m-g3jw-g9cj, GHSA-rgj7-g3m4-5g8c, GHSA-wq5f-xc86-pv6w).
  3. Validar que `video-worker/src/branding.js` permanece compatível com `sharp@^0.35.6` (uso de `.resize()`, `.composite()`, `.png()`).
- **Critério de aceite verificável:**
  - `npm audit` na raiz retorna `found 0 vulnerabilities`.
  - `npm --prefix video-worker audit` retorna `found 0 vulnerabilities`.
  - `node --check video-worker/src/branding.js`, `npm run lint` e `npm run build` concluem com exit code `0`.

---

#### `TASK-02` — Hardening de credenciais, timeouts, fila offline e comandos NOC em `totem_fox.py`
- **Prioridade:** `P0`
- **Frente:** Frente 1 (Edge Python)
- **Arquivos exatos:**
  - Modificar: `scripts/totem/totem_fox.py`
- **Especificação técnica objetiva:**
  1. **Eliminação de TOCTOU em `salvar_config()` (linhas 190–201):** substituir a abertura padrão de `tmp_path` por criação atômica já com permissão restrita:
     ```python
     fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
     with os.fdopen(fd, "w", encoding="utf-8") as f:
         json.dump(self.config, f, indent=4)
     os.replace(tmp_path, CONFIG_FILE)
     ```
     Garante que `token_autenticacao` e `rtsp_url` nunca existam temporariamente com umask padrão legível.
  2. **Sanitização ampliada de segredos em logs/telemetria:** criar função `sanitizar_segredos_log(texto)` (e integrá-la em `sanitizar_credenciais_rtsp` / `_sanitizar_estrutura`) para mascarar também:
     - Parâmetros sensíveis em URLs assinadas (`X-Amz-Signature=[^&\s]+`, `X-Amz-Credential=[^&\s]+`, `token=[^&\s]+` → substituídos por `***`).
     - Tokens de totem (`fox_tok_[0-9a-fA-F]+` → `fox_tok_***`).
     Aplicar explicitamente em `enviar_heartbeat()` (linha 566 `res.text[:160]`), `processar_e_enviar_lance()` (linhas 937–938), `registrar_evento()` e `_enviar_resultado_comando()`.
  3. **Sessão HTTP dedicada e timeouts `(connect, read)`:** instanciar `self.http = requests.Session()` no `__init__` e substituir `requests.get/post/put` por `self.http.get/post/put` com tuplas explícitas `(connect_timeout, read_timeout)`:
     - `/api/totem/pair`: `(5, 15)` no `POST` e `(5, 10)` no `GET`.
     - `/api/totem/heartbeat`: `(5, 10)`.
     - `/api/totem/upload-url` e `/api/totem/replays`: `(5, 20)`.
     - `PUT` do MP4: `(10, 90)`; `PUT` da thumbnail: `(5, 25)`.
  4. **Exceção tipada + backoff exponencial com jitter na `processar_fila_offline()` (linhas 745–830 e 994–1031):**
     - Definir classe `ErroHttpUpload(RuntimeError)` armazenando `status_code`, `mensagem` e `retry_after` (extraído do header `Retry-After` quando numérico).
     - Lançar `ErroHttpUpload` em `_enviar_para_nuvem()` quando a resposta não for `200`/`201`.
     - Em `processar_fila_offline()`, substituir `time.sleep(30)` fixo por backoff exponencial com jitter (`30s -> 60s -> 120s -> 300s`, com jitter de `0..5s`, resetando para `30s` após qualquer envio bem-sucedido).
     - Tratar `status_code in (400, 422)` movendo para `quarentena/` (comportamento atual preservado sem depender de string `"(400)"`).
     - Tratar `status_code in (401, 403)` (token revogado ou arena pausada) pausando o loop por `300s` sem quarentenar o vídeo.
     - Tratar `status_code == 429` respeitando `retry_after` (limitado entre `30s` e `300s`).
  5. **Compatibilidade com `NoNewPrivileges=true` em `_executar_comando_remoto()` (linhas 651–675):**
     - Na ação `restart_service`: substituir `subprocess.Popen(["sudo", "systemctl", "restart", "foxreplay"])` por envio da confirmação `"completed"`, `time.sleep(1)`, `self.executando = False` e `os._exit(1)` (o `foxreplay.service` possui `Restart=always` e `RestartSec=5`, reiniciando o daemon sem `sudo`).
     - Na ação `update_totem`: verificar antes se `(Path(repo_dir) / ".git").exists()`; caso negativo, devolver `status="failed"` com mensagem clara (`"Instalação sem repositório git em /opt/foxreplay; atualize via instalador oficial."`). Caso exista e o pull atualize arquivos, reiniciar via `self.executando = False; os._exit(1)`.
     - Na ação `reboot`: executar `subprocess.run(["sudo", "-n", "reboot"], capture_output=True, text=True, timeout=5)` após enviar resposta; se retornar erro por `NoNewPrivileges=true` ou falta de `sudoers`, enviar `status="failed"` ao NOC explicando a restrição de privilégios em vez de falhar silenciosamente.
- **Critério de aceite verificável:**
  - `python -m py_compile scripts/totem/totem_fox.py` retorna exit code `0`.
  - Teste rápido via `python -c` confirma: (a) `sanitizar_segredos_log` mascara `rtsp://user:pass@192.168.4.137`, `X-Amz-Signature=deadbeef` e `fox_tok_abcdef1234567890`; (b) `ErroHttpUpload` preserva `status_code` e `retry_after`; (c) `salvar_config` cria arquivo com `0o600`.

---

#### `TASK-03` — Verificação SRI no instalador, correção de prazo no Kiosk e Guia de Hardening do Raspberry Pi
- **Prioridade:** `P0`
- **Frente:** Frente 1 (Edge / Infraestrutura Raspberry Pi)
- **Arquivos exatos:**
  - Modificar: `scripts/totem/install_totem.sh`, `scripts/totem/display.html`
  - Criar: `docs/RASPBERRY_HARDENING.md`
- **Especificação técnica objetiva:**
  1. Em `scripts/totem/install_totem.sh` (passo 6, linhas 36–41): após baixar `/tmp/qrcode.min.js`, validar o digest SHA-512 em Base64 contra o hash SRI oficial (`CNgIRecGo7nphbeZ04Sc13ka07paqdeTu0WR1IM4kNcpmBAUSHSQX0FslNhTDadL4O5SAGapGt4FodqL8My0mA==`) usando `openssl dgst -sha512 -binary /tmp/qrcode.min.js | openssl base64 -A`. Se o hash divergir ou `openssl` falhar na verificação, remover `/tmp/qrcode.min.js` e emitir aviso claro sem mover para `/opt/foxreplay/qrcode.min.js`.
  2. Em `scripts/totem/display.html` (linha 340): corrigir o texto de retenção de `"Disponível na nuvem por 14 dias. Salve no seu perfil para guardar para sempre."` para `"Disponível na nuvem por 5 dias. Salve no seu perfil para guardar para sempre."` (alinhado com `expurgar_replays_antigos()` e com `/jogada`).
  3. Criar `docs/RASPBERRY_HARDENING.md` como checklist operacional copiável cobrindo:
     - **Firewall UFW:** `ufw default deny incoming`, `ufw default allow outgoing`, liberação de SSH restrita à sub-rede/VPN de administração (ex.: `ufw allow from <IP_ADMIN_OU_VPN> to any port 22 proto tcp`), bloqueio explícito de acesso externo à porta `8080` (Kiosk restrito a `127.0.0.1`), e regras da interface isolada `eth0` (`192.168.4.0/24` com `net.ipv4.ip_forward=0` e tráfego apenas entre `192.168.4.1` e câmera `192.168.4.137` nas portas RTSP 554/8554).
     - **SSH apenas por chave (`/etc/ssh/sshd_config.d/99-foxreplay.conf`):** `PasswordAuthentication no`, `PermitRootLogin no`, `PubkeyAuthentication yes`, `KbdInteractiveAuthentication no`, `MaxAuthTries 3`, `X11Forwarding no`.
     - **Proteção contra força bruta e atualizações:** instalação e habilitação de `fail2ban` (jail `sshd`) e `unattended-upgrades`.
     - **Auditoria de permissões e serviços:** verificação de `/etc/foxreplay` (`700`), `/etc/foxreplay/config.json` (`600`), `/etc/foxreplay/totem.env` (`600`), `NoNewPrivileges=true` no `foxreplay.service`, e comando `ss -tulpn` confirmando `127.0.0.1:8080`.
- **Critério de aceite verificável:**
  - `docs/RASPBERRY_HARDENING.md` criado contendo todos os comandos e blocos de configuração acima.
  - `display.html` exibe `"5 dias"` (nenhuma ocorrência de `"14 dias"`).
  - `install_totem.sh` valida o SHA-512 de `qrcode.min.js` antes de instalar.

---

#### `TASK-04` — Rate limiting nas rotas `/api/admin/*` e `/api/replays/[replayId]` + sanitização de erros
- **Prioridade:** `P0`
- **Frente:** Frente 1 (APIs Next.js)
- **Arquivos exatos:**
  - Modificar:
    - `src/app/api/admin/arenas/route.js`
    - `src/app/api/admin/dispositivos/route.js`
    - `src/app/api/admin/dispositivos/commands/route.js`
    - `src/app/api/admin/dispositivos/logs/route.js`
    - `src/app/api/admin/dispositivos/rotate-token/route.js`
    - `src/app/api/replays/[replayId]/route.js`
    - `src/app/api/auth/change-password/route.js`
    - `src/app/api/replays/[replayId]/playback/route.js`
    - `src/app/api/replays/[replayId]/export/route.js`
- **Especificação técnica objetiva:**
  1. Adicionar `verificarRateLimit(request, { chave, identificador: user.id, limite, janelaMs: 60_000 })` logo após a autenticação (`exigirSuperAdminApi` / `autenticarUsuarioApi`), retornando HTTP `429` com header `Retry-After: String(rl.retryAfterSegundos)` quando `!rl.permitido`:
     - `GET /api/admin/arenas`: `chave: 'admin_arenas_get'`, `limite: 60`.
     - `POST /api/admin/arenas`: `chave: 'admin_arenas_post'`, `limite: 20`.
     - `PATCH /api/admin/arenas`: `chave: 'admin_arenas_patch'`, `limite: 20`.
     - `PATCH /api/admin/dispositivos`: `chave: 'admin_dispositivos_patch'`, `limite: 20`.
     - `DELETE /api/admin/dispositivos`: `chave: 'admin_dispositivos_delete'`, `limite: 20`.
     - `GET /api/admin/dispositivos/commands`: `chave: 'admin_disp_cmd_get'`, `limite: 60`.
     - `POST /api/admin/dispositivos/commands`: `chave: 'admin_disp_cmd_post'`, `limite: 15`.
     - `GET /api/admin/dispositivos/logs`: `chave: 'admin_disp_logs_get'`, `limite: 30`.
     - `DELETE /api/admin/dispositivos/logs`: `chave: 'admin_disp_logs_delete'`, `limite: 20`.
     - `POST /api/admin/dispositivos/rotate-token`: `chave: 'admin_disp_rotate_token'`, `limite: 10`.
     - `GET /api/replays/[replayId]`: `chave: 'replay_detail_get'`, `limite: 40`.
     - `DELETE /api/replays/[replayId]`: `chave: 'replay_delete'`, `limite: 20`.
     *(Nota: em `src/app/api/admin/arenas/route.js`, desestruturar `const { user, errorResponse } = await exigirSuperAdminApi(request);` para passar `identificador: user.id`.)*
  2. Em `src/app/api/auth/change-password/route.js` (linhas 81–86): registrar `errUpdate` apenas no servidor (`console.error('Erro ao atualizar senha no Supabase:', errUpdate)`) e retornar mensagem genérica segura: `'Não foi possível atualizar a senha. Verifique os requisitos e tente novamente.'` (removendo `errUpdate.message`).
  3. Em `src/app/api/replays/[replayId]/playback/route.js` (linha 192) e `src/app/api/replays/[replayId]/export/route.js` (linha 340): nunca retornar `error_message` técnico/FFmpeg cru ao cliente público; quando `status === 'failed'`, retornar `'Não foi possível preparar a exportação deste vídeo. Tente novamente.'` (ou `null` quando não falhou).
- **Critério de aceite verificável:**
  - Todas as 12 combinações método/rota acima importam e executam `verificarRateLimit` e retornam `429` + `Retry-After` quando excedido.
  - `change-password/route.js` não repassa `errUpdate.message` na resposta JSON.
  - `playback/route.js` e `export/route.js` não expõem `error_message` bruto do worker ao cliente.
  - `npm run lint` e `npm run build` passam sem erros.

---

### BLOCO 2 — Frente 2: Performance Web, Mobile 4G e Banco de Dados (`P1`)

#### `TASK-05` — Migration `013_performance_indexes.sql` para consultas por arena/quadra/data e NOC
- **Prioridade:** `P1`
- **Frente:** Frente 2 (Banco de Dados)
- **Arquivos exatos:**
  - Criar: `supabase/migrations/013_performance_indexes.sql`
  - Modificar: `supabase/migrations/README.md`
- **Especificação técnica objetiva:**
  1. Criar `supabase/migrations/013_performance_indexes.sql` 100% idempotente (apenas `CREATE INDEX IF NOT EXISTS`, sem alterar `001`..`012`):
     - `CREATE INDEX IF NOT EXISTS idx_arenas_ativa_nome ON public.arenas(nome) WHERE ativa = true;` — acelera listagem ordenada de arenas ativas na Home (`/`), `public_arenas` e `sitemap.js`.
     - `CREATE INDEX IF NOT EXISTS idx_quadras_arena_nome ON public.quadras(arena_id, nome);` — acelera carregamento ordenado de quadras da arena em `/arena/[arenaId]`.
     - `CREATE INDEX IF NOT EXISTS idx_replays_quadra_status_criado ON public.replays(quadra_id, criado_em DESC) WHERE status = 'ready';` — índice parcial para consultas do feed por quadra e janela de data/hora.
     - `CREATE INDEX IF NOT EXISTS idx_totem_commands_pending ON public.totem_commands(dispositivo_id, created_at ASC) WHERE status = 'pending';` — índice parcial para busca de comandos pendentes a cada 20s em `POST /api/totem/heartbeat`.
     - `CREATE INDEX IF NOT EXISTS idx_favoritos_usuario_criado ON public.favoritos(usuario_id, criado_em DESC);` — acelera carregamento da galeria do atleta em `/perfil`.
  2. Atualizar `supabase/migrations/README.md` adicionando o item `13. 013_performance_indexes.sql` na seção "Ordem de Execução".
- **Critério de aceite verificável:**
  - `supabase/migrations/013_performance_indexes.sql` existe com os 5 índices idempotentes acima.
  - Nenhum arquivo em `supabase/migrations/001*`..`012*` foi modificado.
  - `supabase/migrations/README.md` documenta a migração `013`.

---

#### `TASK-06` — Eliminar `select('*')` restantes, deduplicar SSR da Arena e paginar moderação no Dashboard
- **Prioridade:** `P1`
- **Frente:** Frente 2 (Queries Supabase & SSR)
- **Arquivos exatos:**
  - Modificar: `src/app/api/admin/arenas/route.js`, `src/app/dashboard/page.jsx`, `src/app/arena/[arenaId]/page.jsx`, `src/app/dashboard/components/ModerationModal.jsx`
- **Especificação técnica objetiva:**
  1. Em `src/app/api/admin/arenas/route.js` (linhas 258, 267, 351, 365): substituir os 4 `.select('*')` por colunas explícitas:
     - `const ARENA_ADMIN_COLUMNS = 'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, ativa, criado_em';`
     - No fallback pré-V3 (linha 267), usar `'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, criado_em'`.
  2. Em `src/app/dashboard/page.jsx` (linhas 206, 294, 313): substituir os 3 `.select('*')` pela constante explícita `ARENA_DASHBOARD_COLUMNS = 'id, usuario_id, nome, slug, cidade, estado, foto_url, logo_url, patrocinadores, limite_quadras, plano_nome, ativa, criado_em'`.
  3. Em `src/app/dashboard/page.jsx` (linhas 475–515) e `src/app/dashboard/components/ModerationModal.jsx`: substituir `.limit(60)` fixo por paginação incremental com `TAMANHO_PAGINA_MODERACAO = 24`, `.range(offset, offset + 23)` e `{ count: 'exact' }`, adicionando botão "Carregar mais lances" quando `replaysQuadra.length < totalReplaysQuadra`.
  4. Em `src/app/arena/[arenaId]/page.jsx`: importar `{ cache } from 'react'` e envolver `buscarDadosIniciaisArena = cache(async (arenaId) => { ... })` para deduplicar as consultas Supabase entre `generateMetadata()` e `PaginaArena()`.
- **Critério de aceite verificável:**
  - Busca por `\.select\(['"]\*['"]\)` em `src/` retorna **0** ocorrências.
  - `src/app/arena/[arenaId]/page.jsx` utiliza `cache()` do React.
  - `npm run lint` e `npm run build` passam sem erros.

---

#### `TASK-07` — Cache distribuído Upstash Redis com TTL curto para arenas, quadras e patrocinadores
- **Prioridade:** `P1`
- **Frente:** Frente 2 (Cache Redis)
- **Arquivos exatos:**
  - Criar: `src/lib/redisCache.js`, `src/app/api/cache/revalidate-arena/route.js`
  - Modificar: `src/app/page.js`, `src/app/arena/[arenaId]/page.jsx`, `src/app/api/admin/arenas/route.js`, `src/app/dashboard/page.jsx`
- **Especificação técnica objetiva:**
  1. Criar `src/lib/redisCache.js` usando `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` via `fetch` com `AbortSignal.timeout(1500)` (sem novas dependências npm) e fail-open estrito (erros/ausência de env retornam `null` ou `false` sem lançar exceção):
     - `cacheGetJson(key)` (`['GET', key]`)
     - `cacheSetJson(key, value, ttlSeconds)` (`['SET', key, JSON.stringify(value), 'EX', String(ttlSeconds)]`)
     - `cacheDel(...keys)` (`['DEL', ...keys]`)
     - `invalidarCacheArena(arenaId)` (remove `'cache:arenas:publicas'` e `` `cache:arena:${arenaId}:meta` ``).
  2. Em `src/app/page.js`: em `buscarArenasServidor()`, tentar `cacheGetJson('cache:arenas:publicas')` antes de consultar o Supabase; em caso de miss e lista não vazia, gravar com `cacheSetJson('cache:arenas:publicas', data, 120)`.
  3. Em `src/app/arena/[arenaId]/page.jsx`: cachear apenas os metadados de `{ arena, quadras }` (inclui `patrocinadores` ativos) na chave `` `cache:arena:${arenaId}:meta` `` com TTL `60s`. **Não cachear `public_replays`** para preservar a aparição imediata de novos lances gravados na quadra.
  4. Invalidação ativa:
     - Chamar `await invalidarCacheArena(arenaCriada.id)` / `await invalidarCacheArena(arenaAtualizada.id)` em `POST` e `PATCH` de `src/app/api/admin/arenas/route.js`.
     - Criar `POST /api/cache/revalidate-arena` protegida por `autenticarUsuarioApi(request)` + `verificarRateLimit` (20 req/min por `user.id`). Validar `isValidUuid(arenaId)`, confirmar que o usuário é `isSuperAdmin(user)` ou dono da arena em `arenas.usuario_id`, chamar `await invalidarCacheArena(arenaId)` e `revalidatePath(`/arena/${arenaId}`)` + `revalidatePath('/')`.
     - Em `src/app/dashboard/page.jsx`, após salvar logo/patrocinadores ou criar/editar/excluir quadra, disparar `fetchComToken('/api/cache/revalidate-arena', { method: 'POST', body: JSON.stringify({ arenaId }) }).catch(() => {})`.
- **Critério de aceite verificável:**
  - `src/lib/redisCache.js` funciona em modo fail-open quando `UPSTASH_REDIS_REST_URL` não está definido.
  - `/api/cache/revalidate-arena` bloqueia usuários sem permissão na arena (`403`) e valida UUID (`400`).
  - `npm run lint` e `npm run build` passam sem erros.

---

#### `TASK-08` — Mídia R2 (`Cache-Control`/Range), `next/font`/`preconnect`, `ReplayThumbnail` e Skeleton Loaders
- **Prioridade:** `P1`
- **Frente:** Frente 2 (Mídia & Frontend Performance)
- **Arquivos exatos:**
  - Modificar:
    - `src/lib/r2Storage.js`
    - `video-worker/src/storage.js`
    - `src/app/layout.js`
    - `src/components/ReplayThumbnail.jsx`
    - `src/app/arena/[arenaId]/loading.jsx`
    - `src/app/arena/[arenaId]/components/ArenaReplaysGrid.jsx`
    - `src/app/jogada/loading.jsx`
    - `src/app/jogada/page.jsx`
    - `src/app/perfil/loading.jsx`
    - `src/app/dashboard/loading.jsx`
- **Especificação técnica objetiva:**
  1. **Headers de cache/streaming no R2 (preservando totens legados):**
     - Em `src/lib/r2Storage.js`: em `createR2SignedGetUrl()`, incluir `ResponseCacheControl: 'private, max-age=1800'` e `ResponseContentType: 'video/mp4'` no `GetObjectCommand` (suporte nativo a `Range` / `206 Partial Content`). **Não** alterar `createR2SignedUploadUrl()` para manter compatibilidade com `PUT` de totens antigos em campo.
     - Em `video-worker/src/storage.js`: atualizar `CacheControl` de `uploadExportVideo` para `'public, max-age=432000, immutable'`.
  2. **Fontes e `preconnect` dinâmico em `src/app/layout.js`:**
     - Explicitar `display: "swap"` nas instâncias `Geist` e `Geist_Mono`.
     - Remover a URL R2 hardcoded (`https://pub-ec7ebae098ab4ace83cad22be6d4b711.r2.dev`) e resolver dinamicamente as origens de `process.env.R2_PUBLIC_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_URL` e `process.env.NEXT_PUBLIC_SUPABASE_URL` via helper seguro (`new URL(...).origin` em `try/catch`), renderizando `<link rel="preconnect" ... crossOrigin="anonymous" />` e `<link rel="dns-prefetch" ... />` apenas quando válidas.
  3. **`src/components/ReplayThumbnail.jsx`:**
     - Ajustar `sizes` para `"(max-width: 640px) 100vw, (max-width: 768px) 50vw, (max-width: 1024px) 33vw, 25vw"`.
     - Adicionar estado local `erroImagem` com `onError={() => setErroImagem(true)}` na `<Image>` para exibir o poster esportivo SVG/CSS em vez de imagem quebrada quando houver falha de rede 4G.
  4. **Skeleton Loaders estruturais (zero CLS):**
     - `src/app/arena/[arenaId]/loading.jsx`: skeleton espelhando header + card de filtros da arena + grid de 8 cards `aspect-video` com `animate-pulse`.
     - `src/app/arena/[arenaId]/components/ArenaReplaysGrid.jsx`: no estado `carregandoReplays`, renderizar grid de 8 cards skeleton (`p-3.5` cabeçalho + `aspect-video` cinza) no lugar do spinner centralizado.
     - `src/app/jogada/loading.jsx` e estados `carregando` / `Suspense fallback` em `src/app/jogada/page.jsx`: skeleton estrutural compatível com player `max-w-[330px] aspect-[9/16]` + CTA principal + linha de ações secundárias.
     - `src/app/perfil/loading.jsx` e `src/app/dashboard/loading.jsx`: skeletons estruturais correspondentes aos cards principais.
- **Critério de aceite verificável:**
  - Nenhuma URL R2 hardcoded permanece em `src/app/layout.js`.
  - `ReplayThumbnail.jsx` possui `onError` com fallback visual limpo.
  - `ArenaReplaysGrid.jsx`, `arena/[arenaId]/loading.jsx` e `jogada/loading.jsx` exibem skeletons estruturais.
  - `npm run lint` e `npm run build` passam sem erros.

---

### BLOCO 3 — Frente 3: Conformidade LGPD, Direito de Imagem e CDC (`P1`)

#### `TASK-09` — Páginas de Termos de Uso (`/termos`) e Política de Privacidade (`/privacidade`)
- **Prioridade:** `P1`
- **Frente:** Frente 3 (Conformidade Legal)
- **Arquivos exatos:**
  - Criar: `src/lib/legalInfo.js`, `src/app/termos/page.jsx`, `src/app/privacidade/page.jsx`
  - Modificar: `src/app/sitemap.js`
- **Especificação técnica objetiva:**
  1. Criar `src/lib/legalInfo.js` centralizando identificação do fornecedor (Decreto 7.962/2013 — CDC) sem dados fictícios:
     - `RAZAO_SOCIAL`: `process.env.NEXT_PUBLIC_LEGAL_RAZAO_SOCIAL || 'FOX REPLAY Tecnologia Esportiva'`
     - `CNPJ`: `process.env.NEXT_PUBLIC_LEGAL_CNPJ || null`
     - `ENDERECO`: `process.env.NEXT_PUBLIC_LEGAL_ENDERECO || null`
     - `EMAIL_DPO`: `process.env.NEXT_PUBLIC_DPO_EMAIL || 'privacidade@foxreplay.com.br'`
     - `DATA_ATUALIZACAO`: `'14/12/2026'`
  2. Criar `src/app/termos/page.jsx` (Server Component com `metadata` e `alternates: { canonical: '/termos' }`) cobrindo:
     - Natureza do serviço (gravação sob demanda dos últimos 30 segundos ao acionar o botão físico na quadra).
     - Direito de Imagem em ambientes esportivos (sinalização na arena, uso pessoal/esportivo dos clipes, proibição de uso difamatório ou comercial não autorizado de terceiros).
     - Retenção mínima de **5 dias corridos** para lances gerais e preservação apenas quando salvo na conta do atleta.
     - Transparência de publicidade/patrocinadores exibidos nas exportações (Art. 36 do CDC).
     - Identificação do fornecedor (`legalInfo.js`) e canais de atendimento (WhatsApp + e-mail).
  3. Criar `src/app/privacidade/page.jsx` (Server Component com `metadata` e `alternates: { canonical: '/privacidade' }`) cobrindo a LGPD (Lei 13.709/2018):
     - Papéis de tratamento (Arena Parceira e Fox Replay), categorias de dados (vídeo/áudio de quadra, cadastro opcional de atleta, logs técnicos mínimos de segurança/rate limit).
     - Bases legais e finalidade estrita.
     - Prazos de retenção e expurgo automático diário (5 dias para vídeos gerais; 30 dias para logs técnicos de totem).
     - **Fluxo objetivo para solicitação de exclusão de vídeo pelo titular (Art. 18 LGPD):** passo a passo claro (informar UUID ou link do replay) com botões diretos para WhatsApp (`montarUrlWhatsAppSuporte`) e e-mail do Encarregado/DPO (`mailto:${EMAIL_DPO}`).
     - Suboperadores essenciais (Supabase, Cloudflare R2, Vercel, Upstash) e medidas técnicas de segurança (TLS, bucket privado, URLs assinadas temporárias).
  4. Adicionar `/termos` e `/privacidade` em `rotasEstaticas` de `src/app/sitemap.js`.
- **Critério de aceite verificável:**
  - `/termos` e `/privacidade` são gerados sem erros no `npm run build` e aparecem em `/sitemap.xml`.
  - Ambas as páginas contêm navegação de volta, dados do fornecedor e canais de exclusão LGPD (WhatsApp + `mailto:`).
  - `npm run lint` e `npm run build` passam sem erros.

---

#### `TASK-10` — Links legais visíveis em toda a jornada + Documentação R2 Lifecycle & Transparência LGPD
- **Prioridade:** `P1`
- **Frente:** Frente 3 (Conformidade Legal & Retenção R2)
- **Arquivos exatos:**
  - Modificar:
    - `src/app/components/landing/LandingFooter.jsx`
    - `src/app/para-arenas/components/Footer.jsx`
    - `src/app/arena/[arenaId]/ArenaClient.jsx`
    - `src/app/jogada/page.jsx`
    - `src/app/jogada/components/JogadaModals.jsx`
    - `src/app/entrar/page.jsx`
    - `src/app/para-arenas/components/LeadFormSection.jsx`
    - `src/app/dashboard/components/QrPrintFlyer.jsx`
  - Criar: `docs/LGPD_R2_RETENTION.md`
- **Especificação técnica objetiva:**
  1. Exibir links `<Link href="/termos">Termos de Uso</Link>` e `<Link href="/privacidade">Política de Privacidade</Link>` em: `LandingFooter.jsx`, `para-arenas/components/Footer.jsx`, rodapé de `ArenaClient.jsx` e rodapé de `jogada/page.jsx`.
  2. Em `src/app/jogada/components/JogadaModals.jsx` (modal de Privacidade e Imagem): adicionar botão alternativo via e-mail (`mailto:${EMAIL_DPO}` com assunto e corpo pré-preenchidos incluindo `jogadaId`) e link para `/privacidade`.
  3. Em `src/app/entrar/page.jsx` (modo `'cadastro'`): adicionar checkbox obrigatório de aceite dos Termos de Uso e Política de Privacidade com links `target="_blank"` para `/termos` e `/privacidade`, bloqueando o envio caso não marcado e gravando `termos_aceitos_em: new Date().toISOString()` em `options.data` do `supabase.auth.signUp`.
  4. Em `src/app/para-arenas/components/LeadFormSection.jsx`: adicionar nota informativa abaixo do botão de envio sobre uso exclusivo dos dados para contato comercial conforme `/privacidade`.
  5. Em `src/app/dashboard/components/QrPrintFlyer.jsx`: incluir aviso compacto no rodapé impresso sobre captação de imagens esportivas e canal de remoção em `foxreplay.com.br/privacidade`.
  6. Criar `docs/LGPD_R2_RETENTION.md` documentando:
     - **Cloudflare R2 Object Lifecycle Rules:**
       - Regra 1 (imediata): `abort-incomplete-multipart-1d` (abortar uploads multipart incompletos após 1 dia).
       - Regra 2 (imediata e segura): `expire-exports-7d` (prefixo `exports/`, deletar após 7 dias — exportações são regeneráveis sob demanda).
       - Regra 3 (estratégia para `raw/` preservando favoritos): explicar que o cron `/api/cron/expurgo` já remove `raw/` não favoritados após 5 dias, alertar que lifecycle cego em `raw/` removeria favoritos com >7 dias e detalhar o padrão recomendado (migrar/copiar favoritados para prefixo `favorites/` antes de ativar `expire-raw-7d`).
     - **CORS recomendado no R2** (`AllowedHeaders: ["Range", "Content-Type", "Content-Length"]`, `ExposeHeaders: ["Content-Range", "Accept-Ranges", "Content-Length", "ETag"]`).
     - **Transparência publicitária (CDC Art. 36)** para exibição de patrocinadores.
- **Critério de aceite verificável:**
  - Links `/termos` e `/privacidade` visíveis em todas as páginas públicas principais.
  - Cadastro de atleta em `/entrar` impede criação de conta sem aceite explícito dos termos.
  - `docs/LGPD_R2_RETENTION.md` criado com as 3 regras de lifecycle e JSON de CORS.
  - `npm run lint` e `npm run build` passam sem erros.

---

### BLOCO 4 — Frente 4: UX Mobile na Quadra (`P2`)

#### `TASK-11` — Refatoração UX Mobile da Tela do Replay (`/jogada`)
- **Prioridade:** `P2`
- **Frente:** Frente 4 (UX Mobile)
- **Arquivos exatos:**
  - Modificar: `src/app/jogada/page.jsx`, `src/app/globals.css`
- **Especificação técnica objetiva:**
  1. **Lei de Fitts (`>= 48px`):**
     - Botão "Voltar" no header: `min-h-[48px] min-w-[48px] px-3.5`.
     - Botão de tela cheia sobre o player: ampliar de `w-9 h-9` para `w-12 h-12` (`48px × 48px`).
     - CTA principal de download: `min-h-[54px]`.
     - Botões secundários: `min-h-[48px]`.
     - Botão "Privacidade: Solicitar remoção deste vídeo": `min-h-[44px]`.
  2. **Efeito Von Restorff + Lei de Hick:**
     - Destacar o CTA principal **"Baixar Replay na Galeria"** com alto contraste (`bg-[#FF9900] hover:bg-[#E68A00] text-[#111111] font-black shadow-lg shadow-amber-500/25`), tornando-o o único ponto focal âmbar de ação na tela.
     - Simplificar os 3 botões secundários (`Salvar`, `WhatsApp`, `Compartilhar`) para **2 botões amplos (`grid-cols-2 gap-2.5`, `min-h-[48px]`)**: **"Compartilhar"** (aciona `navigator.share` nativo no mobile, com fallback para WhatsApp/copiar link no desktop) e **"Salvar no Perfil"** (`Salvo` quando favoritado).
  3. **Limiar de Doherty (< 400ms) + Regra de Pico e Fim:**
     - Resposta visual imediata ao toque (`active:scale-[0.98] transition-all duration-200 ease-out`) e barra de progresso indeterminada sutil abaixo do CTA durante `exportando`.
     - Adicionar estado `downloadConcluido` (duração de 4s após disparo do download): muda o CTA para estado de confirmação positiva (`bg-emerald-600 text-white` com ícone check + `"Replay salvo! Pronto para postar"`), executa feedback háptico suave se suportado (`navigator.vibrate?.(20)`) e exibe micro-banner incentivando o compartilhamento.
  4. **Transparência de Patrocinadores (Frente 3 + UX):**
     - Quando `dados.patrocinadores` tiver itens ativos (`ativo !== false && (logo_url || nome)`), exibir seção discreta abaixo das ações com rótulo explícito **"Apoio da Arena • Patrocinadores"** e até 4 logos carregadas com `next/image` (`loading="lazy"`, `unoptimized={!isOptimizableImageUrl(p.logo_url)}`).
- **Critério de aceite verificável:**
  - Todos os botões principais de `/jogada` possuem área de toque `>= 48px` no mobile.
  - CTA principal é o único destaque `#FF9900`; ações secundárias reduzidas a 2 botões em `grid-cols-2`.
  - Conclusão de download exibe feedback positivo claro por 4s.
  - Patrocinadores ativos exibem rótulo transparente `"Apoio da Arena • Patrocinadores"`.
  - `npm run lint` e `npm run build` passam sem erros.

---

#### `TASK-12` — Refatoração UX Mobile do Feed da Arena (`/arena/[arenaId]`) e Micro-interações
- **Prioridade:** `P2`
- **Frente:** Frente 4 (UX Mobile)
- **Arquivos exatos:**
  - Modificar: `src/app/globals.css`, `src/app/arena/[arenaId]/ArenaClient.jsx`, `src/app/arena/[arenaId]/components/ArenaReplaysGrid.jsx`
- **Especificação técnica objetiva:**
  1. **Micro-interações em `src/app/globals.css`:**
     - Criar keyframe `cardReveal` (`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); }`) e classe `.animate-card-enter` (`animation: cardReveal 220ms cubic-bezier(0.22, 1, 0.36, 1) both;`).
     - Incluir `.animate-card-enter { animation: none; }` dentro de `@media (prefers-reduced-motion: reduce)`.
  2. **Lei de Fitts (`>= 48px` no mobile) em `ArenaClient.jsx`:**
     - Botão `Início` no header: `min-h-[48px] sm:min-h-[40px] px-3.5`.
     - Botão seletor de Quadra, os 4 botões da toolbar (`Hoje`, `Data`, `Todos`, `Horário`) e o botão de limpar filtros: `min-h-[48px] sm:min-h-[40px]` (e `min-w-[48px] sm:min-w-[40px]` no reset).
     - Itens dos popovers de Quadra, Data e Horário: `min-h-[44px]`; botões fechar (`×`) com `w-10 h-10`.
     - Transições `transition-all duration-200 ease-out`.
  3. **Stagger sutil e paginação tátil em `ArenaReplaysGrid.jsx`:**
     - Aplicar `.animate-card-enter` nos cards de replay com `style={{ animationDelay: `${Math.min(idx * 35, 280)}ms` }}` (stagger máximo de `280ms`).
     - Elevar os botões de paginação (`Anterior`, números, `Próxima`) de `h-9` para `min-h-[48px] min-w-[44px] sm:min-h-[40px]` e botão `Redefinir Filtros` para `min-h-[48px] px-5`.
     - Garantir resposta imediata no toque (`active:scale-[0.98] transition-all duration-150`) somada ao spinner imediato no botão Play (`abrindoReplayId`).
- **Critério de aceite verificável:**
  - Filtros, seletor de quadra, botão voltar e paginação possuem `min-h-[48px]` em viewport mobile.
  - Cards entram com stagger suave `<= 280ms` desabilitado em `prefers-reduced-motion`.
  - `npm run lint` e `npm run build` passam sem erros.
