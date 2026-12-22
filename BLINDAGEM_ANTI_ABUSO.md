# Blindagem Anti-Abuso, AppSec e FinOps — Fox Replay

## 1. Cabeçalho e Escopo da Auditoria

- **Projeto:** Fox Replay (`Next.js 16.4.6` App Router na Vercel, Supabase Auth + Postgres + Storage, Cloudflare R2, Upstash Redis REST, `video-worker` Node.js 22 + FFmpeg em VPS/Docker, Totem Edge Raspberry Pi em Python/Bash).
- **Data da auditoria:** 2026-12-22
- **Modo de execução:** **Somente leitura** — nenhum arquivo de código, migração ou configuração do projeto foi modificado.
- **Objetivo:** Mapear vulnerabilidades de segurança, vetores de abuso automatizado (bots, força bruta, scraping) e riscos de explosão de custos (*Denial of Wallet*) sob pico malicioso em produção.

### Pontos Positivos Já Existentes
- **Rate limit distribuído com Lua no Upstash Redis:** `SLIDING_WINDOW_LUA` em `src/lib/rateLimit.js:12-29` e extração segura de IP na Vercel via `x-vercel-forwarded-for` em `src/lib/rateLimit.js:50-64`.
- **Proteção contra SSRF em imagens de branding:** allowlist de origem (`NEXT_PUBLIC_SUPABASE_URL` / `midia-arenas` e `R2_PUBLIC_URL`), `redirect: 'error'`, validação de `Content-Type` e limite de `5 MB` em `src/lib/brandingService.js:80-191` e `video-worker/src/branding.js:47-208`.
- **Comparação timing-safe de segredos:** `compararSeguro` (`crypto.timingSafeEqual`) em `src/lib/totemAuth.js:23-29`, `src/app/api/cron/expurgo/route.js:18` e `video-worker/src/index.js:43-49`.
- **Resposta genérica em recuperação de senha:** `POST /api/auth/forgot-password` retorna `MENSAGEM_GENERICA` e usa URL fixa de ambiente (`getServerAppUrl`) em `src/app/api/auth/forgot-password/route.js:6-7,53,62-71`.
- **Integridade de planos e cotas no Postgres:** triggers `proteger_campos_plano_arena`, `limitar_cota_inicial_arena` e `forcar_limite_quadras` em `supabase/migrations/002_security_scalability.sql:57-142` e `003_roles_noc.sql:18-40`.
- **Superfícies ausentes hoje:** não há Server Actions (`'use server'`), CORS aberto (`*`), webhooks de pagamento nem APIs de LLM/IA/SMS expostos no repositório.

---

## 2. Resumo Executivo — Os 5 Maiores Riscos Financeiros e Técnicos Hoje

1. **Explosão de FFmpeg / R2 / Sharp via `POST /api/replays/[replayId]/export` público sem auth, sem backpressure e sem circuit breaker (`ABU-01`)**
   Qualquer bot pode varrer UUIDs públicos em `/arena/[arenaId]` ou `public_replays` e disparar transcodificações `1080x1920` para toda a base, além de re-enfileirar indefinidamente exportações com status `failed` (`src/lib/exportQueue.js:234-245,322-354`). Isso satura a CPU/disco da VPS do `video-worker`, trava a fila para atletas reais e multiplica operações Classe A/B no Cloudflare R2 e processamento Sharp na Vercel.

2. **Proxy global (`src/proxy.js`) executando `getUser()` em rotas públicas/404 + `/api/totem/*` autenticando no banco ANTES do rate limit (`ABU-02`, `ABU-03`)**
   O `proxy` (`src/proxy.js:13-23,60-64`) chama `updateSession` (`src/lib/supabase/proxy.js:47`) em toda página pública e 404; um flood com cookie `sb-*-auth-token` forjado força chamadas HTTP ao Supabase Auth em cada requisição. Em paralelo, um ataque com Bearer tokens aleatórios em `/api/totem/{heartbeat,upload-url,replays,release}` executa **2 queries `service_role`** (`src/lib/totemAuth.js:67-109`) antes de qualquer rate limit, podendo esgotar conexões Postgres/Auth e derrubar a frota de totens.

3. **Auth aberta sem CAPTCHA/Turnstile (`signInWithPassword` / `signUp` direto no browser + `forgot-password` sem limite por e-mail) + Bypass permanente de expurgo via `favoritos` ilimitados (`ABU-04`, `ABU-05`)**
   Bots podem rodar *credential stuffing* e criar milhares de contas falsas de atleta diretamente no Supabase Auth (inflando MAUs e cota de e-mail SMTP). Com uma única conta gratuita, um atacante pode favoritar todos os replays da plataforma (`supabase/migrations/002_security_scalability.sql:273-277`), bloqueando permanentemente a rotina de expurgo de 5 dias (`supabase/migrations/006_both_on_demand.sql:236-239`) — gerando *Denial of Wallet* perpétuo no R2 e violação de retenção LGPD.

4. **Abuso do otimizador de imagens `/_next/image` com wildcards `**.supabase.co` e `**.r2.dev` (`ABU-06`)**
   `next.config.mjs:52-61,77-81` permite otimização AVIF/WebP para qualquer subdomínio `*.supabase.co` e `*.r2.dev` sem `minimumCacheTTL` elevado. Um atacante pode usar `/_next/image` como proxy pago de imagens de seus próprios buckets ou variar parâmetros `w`/`q` em milhares de thumbnails, gerando cobrança alta em *Vercel Image Optimization* e CPU.

5. **Degradação silenciosa (fail-open) do Rate Limit para `new Map()` em memória (`ABU-07`) + polling ocioso de 500 ms no `video-worker` (`ABU-12`)**
   Em `src/lib/rateLimit.js:8-10,148-199,221-226`, se as variáveis do Upstash estiverem ausentes ou o Redis retornar erro/429/timeout de 2 s, todas as rotas caem silenciosamente para `Map` local por instância serverless (falsa proteção distribuída) e geram chuva de `console.warn`. No `video-worker` (`video-worker/src/index.js:11,91-108`), cada slot consulta `claim_next_video_job` a cada 500 ms mesmo com fila vazia (~5,2 milhões a 10,4 milhões de RPCs/mês).

---

## 3. Análise Técnica Detalhada por Bloco

### Bloco 1 — Autenticação e Força Bruta (Login, Cadastro, Reset de Senha, OTP)

#### Mapeamento das rotas e fluxos de Auth
- **Login e Cadastro de Atletas (Client → Supabase Auth):** `src/app/entrar/page.jsx:162` (`supabase.auth.signInWithPassword`) e `src/app/entrar/page.jsx:185` (`supabase.auth.signUp`).
- **Recuperação de Senha (API Route → Supabase Auth):** `src/app/api/auth/forgot-password/route.js:54` (`resetPasswordForEmail`), acionada por `src/app/entrar/page.jsx:145`.
- **Redefinição / Convite OTP (Client → Supabase Auth):** `src/app/redefinir-senha/page.jsx:49,55,64` (`verifyOtp`, `exchangeCodeForSession`, `updateUser`).
- **Alteração de Senha Autenticada (API Route):** `src/app/api/auth/change-password/route.js:64,77` (reautentica via `signInWithPassword` e atualiza via `admin.updateUserById`), acionada por `src/app/perfil/page.jsx:332`.
- **Atualização de Perfil:** `src/app/perfil/page.jsx:287` (`supabase.auth.updateUser`).
- **Provisionamento de Gestor (NOC Admin):** `src/app/api/admin/arenas/route.js:689` (`supabaseAdmin.auth.admin.generateLink({ type: 'invite' })`).
- **Validação de Sessão no Servidor:** `src/proxy.js:15` (`updateSession` → `src/lib/supabase/proxy.js:47`), `src/lib/adminRouteAuth.js:13,44` e `src/app/admin/page.jsx:13`.

#### Proteção contra múltiplas tentativas e Anti-Bot
- **Sem CAPTCHA/Turnstile (`ABU-04`):** nenhum formulário (`/entrar`, `/redefinir-senha`, `forgot-password`) exige verificação anti-bot antes de acionar Supabase Auth ou envio de e-mail.
- **Login e Cadastro diretos no browser:** `signInWithPassword` e `signUp` em `src/app/entrar/page.jsx:162,185` vão direto ao endpoint público do Supabase Auth, sem passar por rota Next.js com rate limit por IP/e-mail ou Turnstile.
- **`forgot-password` só limita por IP:** `src/app/api/auth/forgot-password/route.js:15-19` aplica `5 req / 15 min` apenas por IP (`identificador` ausente), permitindo que IPs distribuídos bombardeiem o mesmo e-mail alvo (esgotando cota SMTP/Supabase e gerando spam).
- **`change-password` só limita por `user.id`:** `src/app/api/auth/change-password/route.js:17-22` usa `identificador: user.id` (`5 req / 15 min`), sem bucket adicional por IP e sem `validarOrigemMutacaoAdmin(request)` (`ABU-22`).

#### Enumeração de Usuários (`ABU-15`)
- Em `src/app/entrar/page.jsx:206-207`, o bloco `catch` exibe `err.message` bruto retornado pelo Supabase Auth (ex.: `"User already registered"` no cadastro vs. `"Invalid login credentials"` ou `"Email not confirmed"` no login), permitindo enumerar contas cadastradas.
- Em `src/app/redefinir-senha/page.jsx:73-76`, `err?.message` também é exibido diretamente ao usuário.
- Ponto positivo: `src/app/api/auth/forgot-password/route.js:6-7,62-71` já retorna resposta genérica uniforme.

#### Loops e excesso de chamadas de sessão/token (`ABU-03`, `ABU-16`)
- **`src/proxy.js:13-23,60-64` + `src/lib/supabase/proxy.js:47`:** o `matcher` intercepta quase todas as rotas (incluindo `/`, `/para-arenas`, `/arena/*`, `/jogada`, `/api/replays/*` e **rotas 404**). Mesmo para visitantes anônimos em páginas públicas, `updateSession(request)` é executado antes de checar se a rota exige autenticação. Se um bot enviar cookie `sb-*-auth-token` forjado, força chamada de rede ao Supabase Auth em cada requisição.
- **`src/components/AppHeader.jsx:40-92`:** no mount, chama `supabase.auth.getUser()` (linha 75) **e** registra `supabase.auth.onAuthStateChange` (linha 84), que dispara `INITIAL_SESSION` imediatamente no `@supabase/ssr`/`supabase-js` v2. Resultado: `carregarPapel()` roda **2 vezes** no mount (fazendo 2 queries `count` em `arenas`), além da chamada no `proxy.js:44-47` e nas páginas `src/app/perfil/page.jsx:177-190` e `src/app/dashboard/page.jsx:294`. Também reexecuta `arenas` a cada evento `TOKEN_REFRESHED`.

---

### Bloco 2 — Rate Limiting Real vs. Falsa Proteção

#### Rate limit distribuído vs. memória (`ABU-07`)
- `src/lib/rateLimit.js:12-29,148-199` implementa sliding window em Lua via Upstash Redis REST (distribuído), **porém** em `src/lib/rateLimit.js:8-10,99-146,221-226`:
  - Se `UPSTASH_REDIS_REST_URL` ou `UPSTASH_REDIS_REST_TOKEN` não estiverem definidos, ou se o Upstash retornar erro HTTP (inclusive 429 de cota atingida no Upstash), JSON inválido ou timeout de `2000 ms` (`AbortSignal.timeout(2000)` na linha 171), a função cai silenciosamente em `verificarRateLimitMemoria()` (`new Map()` local por instância serverless).
  - Em produção na Vercel, `Map` local não é compartilhado entre lambdas (falsa proteção sob ataque distribuído) e cada falha emite `console.warn('[AUD-05] ...')` (linhas 175, 182, 196), amplificando custos de log.
- **`extrairIpCliente` (`src/lib/rateLimit.js:50-79`):** quando nenhum cabeçalho de IP está presente, retorna `'unknown'`, agrupando todos os clientes sem IP no mesmo bucket global (risco de DoS legítimo). Fora da Vercel, aceita `x-real-ip` / último item de `x-forwarded-for`.

#### Inversão Auth-antes-de-Rate-Limit (`ABU-02`, `ABU-13`)
- Nas 4 rotas de totem autenticadas (`src/app/api/totem/heartbeat/route.js:122-136`, `src/app/api/totem/upload-url/route.js:22-38`, `src/app/api/totem/replays/route.js:44-60`, `src/app/api/totem/release/route.js:15-29`), `autenticarTotem(request)` é chamado **antes** de `verificarRateLimit()`. Cada requisição com token inválido executa até **2 queries `service_role`** na tabela `dispositivos` (`src/lib/totemAuth.js:67-109`).
- Em `/api/admin/*`, `exigirSuperAdminApi(request)` (`src/lib/adminRouteAuth.js:10-57,62-77`) executa `supabaseAdmin.auth.getUser(token)` (linha 44) **antes** do `verificarRateLimit()`, permitindo que floods com `Authorization: Bearer <lixo>` bombardeiem a Auth API sem rate limit prévio por IP.

#### Rotas sem rate limit ou com proteção insuficiente
- **Sem rate limit:** `GET /api/platform/branding` (`src/app/api/platform/branding/route.js:9-35`), `GET /api/admin/branding` (`src/app/api/admin/branding/route.js:47-69`), `GET/POST /api/cron/expurgo` (`src/app/api/cron/expurgo/route.js:6-20`), página SSR dinâmica `/arena/[arenaId]` (`src/app/arena/[arenaId]/page.jsx`) e consultas diretas do browser ao PostgREST (`ArenaClient.jsx`, `HomeClient.jsx`).
- **Escrita pública sem teto global (`ABU-08`):** `POST /api/totem/pair` (`src/app/api/totem/pair/route.js:18-79`) limita apenas `10 req/min/IP`. Uma botnet distribuída pode inserir centenas de milhares de linhas em `pareamentos`, esgotando o espaço de 810.000 códigos (`100-100` a `999-999`).

#### Comportamento esperado ao atingir o limite (HTTP 429)
- Todas as rotas que usam `verificarRateLimit` hoje retornam corretamente `HTTP 429` com header `Retry-After` sem acionar serviços pagos posteriores.
- **Lacuna:** rotas de alto custo (`POST /api/replays/[replayId]/export`, `POST /api/auth/forgot-password`, `POST /api/totem/pair`) devem falhar de forma segura (**fail-closed** ou limite ultra-restrito em produção) se o Upstash Redis ficar indisponível, em vez de liberar tráfego ilimitado via `Map` local.

---

### Bloco 3 — Rotas Caras (IA/LLM, RAG, E-mail, SMS, Storage e Mídia)

> **Nota de escopo:** Não há integrações de IA/LLM, RAG ou SMS neste repositório. As superfícies pagas reais são: **Cloudflare R2** (Storage + Ops Classe A/B), **VPS `video-worker`** (FFmpeg CPU/RAM/disco), **Sharp na Vercel** (CPU/RAM), **Supabase Storage** (egress), **Supabase Auth/SMTP** (MAUs/e-mails), **Vercel Image Optimization** (`/_next/image`) e **Upstash Redis**.

1. **`POST /api/replays/[replayId]/export` + `enqueueReplayExport` (`ABU-01`):**
   - `src/app/api/replays/[replayId]/export/route.js:22-229`: rota **pública** (sem auth), limitada apenas a `20 req/min/IP`.
   - `src/lib/exportQueue.js:145-245,322-354`: quando uma exportação termina em `failed` (ou após 24 h se `ready`), qualquer nova chamada pública **reseta o job para `pending` sem cooldown** e sem limite de re-tentativas globais.
   - Não há verificação de backpressure global nem cota diária/circuit breaker para solicitações `manual` (ao contrário do `enqueueAutoPrerender` em `src/lib/exportQueue.js:459-479`).
   - Em `src/app/api/replays/[replayId]/export/route.js:173-185` e `src/lib/brandingService.js:269-309`, se a versão de branding mudou, a própria função serverless na Vercel baixa imagens e executa `sharp` (`generateOverlayPng1080x1920`) + `PutObject` no R2 por requisição.
2. **Bypass perpétuo de expurgo via `favoritos` (`ABU-05`):**
   - `supabase/migrations/002_security_scalability.sql:273-277` permite que qualquer usuário autenticado (`tipo_usuario: 'atleta'`, cadastro aberto) insira quantas linhas quiser em `favoritos`.
   - `supabase/migrations/006_both_on_demand.sql:236-239` (`expurgar_replays_antigos()`) exclui do expurgo de 5 dias qualquer replay presente em `favoritos`. Um bot com 1 conta pode favoritar 100% dos replays e travar a limpeza do R2 para sempre.
3. **`POST /api/totem/upload-url` e órfãos no R2 (`ABU-10`):**
   - `src/app/api/totem/upload-url/route.js:54-87` aceita ausência de `video_size_bytes` por retrocompatibilidade; quando ausente, `createR2SignedUploadUrl` (`src/lib/r2Storage.js:50-75`) gera URL `PUT` sem `ContentLength` assinado (o totem/atacante com token comprometido pode subir arquivos maiores que 100 MB no R2).
   - Se o upload no R2 concluir mas `POST /api/totem/replays` nunca for chamado, o objeto fica órfão no R2 porque `/api/cron/expurgo` (`src/app/api/cron/expurgo/route.js:26-49`) só apaga chaves retornadas pela tabela `replays`.
4. **`GET /api/replays/[replayId]/playback` e `download` (`ABU-17`):**
   - `src/app/api/replays/[replayId]/playback/route.js:97-104`: dispara `incrementar_visualizacao` sem `after()`, sem deduplicação server-side e executa 4 consultas/operações em paralelo a cada visualização (`route.js:140-158`).
   - `src/app/api/replays/[replayId]/download/route.js:111-128`: fallback legado gera URL assinada ou redireciona direto para o Supabase Storage (onde egress é cobrado por GB, diferentemente do R2).
5. **Upload de imagens em `midia-arenas` (`ABU-19`):**
   - `src/components/ImageUploadField.jsx:54-61` faz upload direto para o bucket `midia-arenas` (`logo-arena_<ts>.ext`) sem apagar o arquivo anterior e sem cota de objetos/bytes por arena nas políticas de `supabase/migrations/003_roles_noc.sql:279-291`.
6. **Timeouts e limites no `video-worker` e clients (`ABU-12`, `ABU-14`):**
   - `src/lib/r2Storage.js:37-45`, `video-worker/src/storage.js:49-53` e `src/lib/supabaseAdmin.js:27-32` não configuram timeout/`AbortSignal` explícito para chamadas HTTP ao S3/R2 e Supabase Admin.
   - `video-worker/src/processor.js:59-62` valida `hasVideo`, mas não impõe teto de duração (ex.: > 180 s) nem de resolução máxima de entrada (ex.: 8K) antes de rodar o FFmpeg (mitigado apenas pelo `JOB_TIMEOUT_MS` de 240 s).

---

### Bloco 4 — Proteção de Banco, Cache e Renderização (Next.js / Supabase)

#### Queries sem `limit`, N+1 e filtros pesados
- `src/app/perfil/page.jsx:203-214`: busca `favoritos` sem `.limit()` e passa todos os `replayIds` em `.in('id', replayIds)` no `public_replays` — quebra URL/PostgREST e pesa no banco se um usuário favoritar milhares de vídeos (`ABU-05`).
- `src/app/arena/[arenaId]/ArenaClient.jsx:378-421`: quando `dataFiltro === 'todas'` e há filtro de horário, constrói `.or(...)` com 5 cláusulas `and(criado_em.gte...,criado_em.lte...)` + `{ count: 'exact' }` direto no PostgREST (`ABU-09`).
- `src/app/arena/[arenaId]/page.jsx:27-63,84-91`: não valida `isValidUuid(arenaId)` antes de consultar Redis (`cache:arena:${arenaId}:meta`) e Supabase (`public_arenas`), não cacheia resultados negativos (404 repetido bate no banco toda vez) e executa `{ count: 'exact' }` em toda visita (`ABU-09`).
- `src/app/page.js:46-49`, `src/app/components/HomeClient.jsx:67-70`, `src/app/sitemap.js:17-20`, `src/app/ativar/page.jsx:49-52`: listam `public_arenas` / `arenas` sem `.limit()` (`ABU-23`).
- `src/app/api/totem/heartbeat/route.js:224-403`: executa 5 a 7 roundtrips sequenciais ao Supabase a cada 60 s por canal (e a cada 2,5 s em `fast_poll`) (`ABU-18`).
- `src/app/api/admin/arenas/route.js:1071-1126`: `DELETE /api/admin/arenas` varre todos os `replays` e `replay_exports` da arena em loops `while (true)` síncronos dentro da função serverless (risco de timeout em arenas grandes), além de fallbacks legados com `Promise.all` N+1 em `buscarMapaGestoresPorIds` (`L175-185`) e paginação sequencial `listUsers` (`L280-295`).
- `video-worker/src/index.js:11,91-108`: `POLL_INTERVAL_MS` fixo em `500 ms` sem backoff ocioso, gerando milhões de RPCs `claim_next_video_job` por mês mesmo sem jobs (`ABU-12`).

#### Cache, ISR e headers `Cache-Control`
- `src/app/arena/[arenaId]/page.jsx`: **não define `export const revalidate`**, diferente de `src/app/page.js:6` (`revalidate = 60`). Como acessa dados dinâmicos sem ISR/cache de página, cada hit de bot bate no Redis e no Postgres.
- `src/lib/platformBranding.js:9-10,35-88`: usa cache apenas em `globalThis` (memória local da lambda, 30 s) em vez de Redis; `invalidatePlatformBrandingCache()` só limpa a instância atual.
- `src/app/api/platform/branding/route.js:9-35`: retorna `s-maxage=30`, mas não tem rate limit — query strings aleatórias (`?cb=123`) furam o CDN e batem na lambda (`ABU-21`).

#### CORS, Server Actions, Validação, RLS e `next.config.mjs`
- **CORS / Server Actions:** não há CORS `*` nem Server Actions (`'use server'`).
- **RLS permissiva (`ABU-11`):** `supabase/migrations/006_both_on_demand.sql:25-29,89-93` cria políticas `USING (true)` para `anon` em `arena_branding_versions` e `replay_exports`. Qualquer anônimo pode consultar diretamente via PostgREST `output_key`, `error_message` (que contém erros internos do FFmpeg/R2 gravados por `video-worker/src/worker.js:182,221`) e metadados de arenas pausadas.
- **CSRF / Auditoria:** `POST /api/auth/change-password` (`src/app/api/auth/change-password/route.js:13`) e `POST /api/cache/revalidate-arena` (`src/app/api/cache/revalidate-arena/route.js:15`) não validam `Origin` (`validarOrigemMutacaoAdmin`), e `src/app/ativar/page.jsx:114-118` chama a RPC `vincular_totem_por_codigo` direto do browser pulando `/api/admin/dispositivos/pair` (sem rate limit nem `admin_audit_logs`) (`ABU-22`).
- **Tamanho de payload:** `POST /api/totem/heartbeat` (`src/app/api/totem/heartbeat/route.js:138`) não limita tamanho do body JSON antes do parse; `arenas.patrocinadores` (`src/app/dashboard/page.jsx:401-408`) não tem validação de tamanho/array máximo no banco (`ABU-18`, `ABU-19`).
- **`next.config.mjs` (`ABU-06`):** `images.remotePatterns` (`L52-61`) usa wildcards `**.supabase.co` e `**.r2.dev`, `localPatterns` (`L42-50`) libera `'/**'`, `formats: ['image/avif', 'image/webp']` (`L78`) gera duas variantes pesadas sem `minimumCacheTTL`, e a CSP (`L26-29`) também usa wildcards `*.supabase.co`, `*.r2.dev` e `*.r2.cloudflarestorage.com`.

---

### Bloco 5 — Webhooks, Pagamentos e Idempotência

- **Webhooks e Pagamentos:** Não há webhooks externos nem integração de gateway de pagamento (Stripe, Mercado Pago, etc.) no código atual. Planos e limites de quadras são gerenciados no NOC (`src/app/api/admin/arenas/route.js`) e protegidos por triggers no Postgres (`supabase/migrations/002_security_scalability.sql:57-142` e `003_roles_noc.sql:18-40`). O formulário comercial (`src/app/para-arenas/components/LeadFormSection.jsx:46-75`) apenas abre link `wa.me` / `api.whatsapp.com` no navegador.
- **Lacunas de Idempotência em fluxos assíncronos (`ABU-18`, `ABU-08`, `ABU-01`):**
  1. `POST /api/totem/replays` (`src/app/api/totem/replays/route.js:236-240`): não há índice `UNIQUE` nem chave de idempotência em `raw_key`/`video_url`. Retries de rede do totem criam registros duplicados em `replays` e múltiplos jobs `prerender`.
  2. `GET /api/totem/pair` (`src/app/api/totem/pair/route.js:138-157`): lê `status === 'vinculado'` e só depois executa `UPDATE ... SET status = 'concluido'` sem condição `.eq('status', 'vinculado')`, criando condição de corrida para entrega dupla do `token_gerado`.
  3. `POST /api/totem/heartbeat` (`src/app/api/totem/heartbeat/route.js:344-385`): ao marcar comando como `running`, não valida se o `UPDATE` com `.eq('status', 'pending')` retornou linha afetada (`.select('id').maybeSingle()`), podendo entregar o mesmo comando duas vezes sob concorrência.
  4. `POST /api/replays/[replayId]/export` (`src/lib/exportQueue.js:234-245`): idempotente para `ready`/`pending`/`processing`, mas reseta `failed` imediatamente sem cooldown.

---

### Bloco 6 — Erros, Logs e Resiliência

#### Vazamento de detalhes internos e amplificação de logs
- **`replay_exports.error_message` (`ABU-11`):** `video-worker/src/worker.js:182,221` grava `err?.message` cru (até 800 chars, podendo incluir caminhos, comandos ou erros R2) em coluna legível publicamente via RLS `anon` (`006_both_on_demand.sql:89-93`).
- **Mensagens de schema/migração em respostas HTTP (`ABU-23`):**
  - `src/app/api/admin/branding/route.js:216,312` (`Tabela platform_settings não encontrada...`)
  - `src/app/api/admin/dispositivos/commands/route.js:385,441,519` (`Execute a migração V7 (totem_commands)...`)
  - `src/app/api/admin/dispositivos/logs/route.js:53` (`Tabela totem_logs ainda não criada...`)
  - `src/app/api/admin/dispositivos/pair/route.js:87` (`error.message` da RPC)
  - `src/components/ImageUploadField.jsx:76` (`Bucket midia-arenas ainda não foi criado...`)
- **Erros crus no cliente (`ABU-15`):** `src/app/entrar/page.jsx:207`, `src/app/redefinir-senha/page.jsx:74` e `src/app/dashboard/page.jsx:437,648,692` exibem `err.message` direto do Supabase.
- **Amplificação de logs (`ABU-07`):** `src/lib/rateLimit.js:175,182,196` dispara `console.warn` em toda requisição quando o Upstash falha ou limita.

#### Dependências, scripts externos e CLI (`ABU-20`, `ABU-23`)
- **`scripts/totem/totem_fox.py:2148-2160,2198-2215`:** nas ações `test_camera` e `diag_network`, `cam_host` extraído de `channel.rtsp_url` é passado diretamente a `subprocess.run(["ping", "-c", "2", "-W", "2", cam_host])` **sem** passar por `_validar_ip_privado()` nem usar `--` antes do argumento (diferente de `ping_host` na linha 2130). Além disso, `channel.rtsp_url` é passado a `ffmpeg`/`ffprobe` (`L481-490,542-559,2164-2176`) sem validação local estrita de esquema/caracteres no daemon.
- **`scripts/totem/foxreplay-netguard.sh:55,84,93` e `scripts/totem/foxreplay-syshelper.sh:176,184`:** ambos rodam como **root** e usam `curl -sS -I -k` (sem verificar certificado TLS) para ler o cabeçalho `Date:` e ajustar o relógio do sistema via `date -u -s "$date_hdr"`. Em uma rede local de arena comprometida (MITM), um atacante pode injetar datas arbitrárias e invalidar certificados TLS ou logs.
- **`video-worker/src/index.js:15,51-60`:** o endpoint `/health` retorna métricas da fila sem autenticação quando `HEALTH_TOKEN` está vazio (`if (!HEALTH_TOKEN) return true`).

---

## 4. Tabela Consolidada de Achados

| ID | Risco | Arquivo / Linha | Cenário de Abuso | Impacto Financeiro / Segurança Estimado | Correção Recomendada | Tipo |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ABU-01** | **Crítico** | `src/app/api/replays/[replayId]/export/route.js:22-229`; `src/lib/exportQueue.js:130-429` | Bot coleta UUIDs públicos e dispara `POST /export` em loop; reseta jobs `failed` infinitamente. | Saturação de CPU/disco da VPS FFmpeg, fila travada, pico de ops R2 e Sharp na Vercel. | Backpressure global (`maxPending`), circuit breaker diário no Redis, cooldown em `failed` (5 min) e WAF/Turnstile ou token curto de sessão. | Código + Infra |
| **ABU-02** | **Crítico** | `src/app/api/totem/{heartbeat,upload-url,replays,release}/route.js`; `src/lib/totemAuth.js:67-109` | Flood com `Authorization: Bearer <aleatorio>` nas rotas de totem. | 2 queries `service_role` por req antes do rate limit; exaustão de DB e queda da frota. | Aplicar `verificarRateLimit` por IP **antes** de `autenticarTotem()`; cachear tokens inválidos/hash em TTL curto no Redis. | Código |
| **ABU-03** | **Crítico** | `src/proxy.js:13-23,60-64`; `src/lib/supabase/proxy.js:47` | Flood em rotas públicas ou 404 com cookie `sb-*-auth-token` forjado. | Chamadas HTTP ao Supabase Auth e invocações Vercel em toda req pública/404. | Só chamar `updateSession()` em `/admin`, `/ativar`, `/dashboard` (ou se houver cookie `sb-*` em rotas de auth/perfil). | Código |
| **ABU-04** | **Crítico** | `src/app/entrar/page.jsx:162,185`; `src/app/api/auth/forgot-password/route.js:15-56` | Credential stuffing, criação em massa de contas de atleta e spam de reset de senha por IPs distribuídos. | Estouro de cota SMTP/Supabase Auth, inflação de MAUs e bloqueio de e-mails legítimos. | Ligar Cloudflare Turnstile no Supabase Auth + validar Turnstile server-side e bucket por e-mail em `forgot-password`. | Código + Painel |
| **ABU-05** | **Crítico** | `supabase/migrations/002_security_scalability.sql:273-277`; `006_both_on_demand.sql:236-239`; `src/app/perfil/page.jsx:203-214` | 1 conta gratuita favorita todos os replays da plataforma, travando o expurgo de 5 dias e quebrando `/perfil`. | Custo perpétuo de storage no Cloudflare R2, violação de retenção LGPD e DoS no `/perfil`. | Trigger limitando `favoritos` por usuário (ex.: 100) + paginação com `.limit()` em `/perfil`. | Código (SQL + UI) |
| **ABU-06** | **Crítico** | `next.config.mjs:52-61,77-81` | Uso de `/_next/image` com URLs de projetos `*.supabase.co` / `*.r2.dev` externos ou variação de `w`/`q`. | Explosão de custos de *Vercel Image Optimization* (Transformations/Cache Writes) e CPU. | Fixar hostnames exatos em `remotePatterns` (sem `**` wildcard), definir `minimumCacheTTL: 2678400` e rate limit no WAF. | Código + Painel |
| **ABU-07** | **Alto** | `src/lib/rateLimit.js:8-10,148-199,221-226` | Queda ou cota excedida do Upstash degrada silenciosamente para `Map` local por lambda + spam de `console.warn`. | Falsa proteção distribuída sob ataque real + custo de logs na Vercel. | Adicionar opção `failClosed: true` para rotas caras em produção e rate-limit no log de erro do Redis. | Código + Painel |
| **ABU-08** | **Alto** | `src/app/api/totem/pair/route.js:18-79,138-157` | Botnet cria centenas de milhares de pareamentos `pendente`; race condition no `GET` entrega token 2x. | Esgotamento dos 810.000 códigos `XXX-XXX`, tabela inchada e risco de vazamento em race. | Teto global de linhas `pendente` (ex.: 200) + `UPDATE ... WHERE status='vinculado' RETURNING` atômico no `GET`. | Código |
| **ABU-09** | **Alto** | `src/app/arena/[arenaId]/page.jsx:27-91`; `ArenaClient.jsx:378-421` | Scraping/flood em `/arena/<lixo>` ou filtros `todas + hora` batem direto no Postgres com `count: 'exact'`. | Alto consumo de CPU/conexões Postgres e invocações SSR na Vercel. | Validar `isValidUuid(arenaId)` antes de Redis/DB, adicionar `revalidate = 30`, cache negativo curto e cache Redis da 1ª página. | Código |
| **ABU-10** | **Alto** | `src/app/api/totem/upload-url/route.js:54-97`; `src/lib/r2Storage.js:50-75`; `src/app/api/cron/expurgo/route.js:26-49` | Totem legado/comprometido sobe >100 MB sem `ContentLength` ou deixa órfãos no R2 não limpos pelo cron. | Armazenamento órfão crescente no R2 e possível timeout do cron em picos de expurgo. | Lifecycle Rule no R2 para `raw/`/multipart incompletos, exigir `video_size_bytes` quando possível e `LIMIT` em lote no cron. | Código + Painel |
| **ABU-11** | **Alto** | `supabase/migrations/006_both_on_demand.sql:25-29,89-93`; `video-worker/src/worker.js:182,221` | `anon` lê `replay_exports` e `arena_branding_versions` direto via PostgREST (`output_key`, `error_message` FFmpeg, arenas pausadas). | Vazamento de erros internos/infra e enumeração de arenas pausadas. | Revogar `SELECT` de `anon` em `replay_exports` e `arena_branding_versions` (acesso só via rotas API). | Código (SQL) |
| **ABU-12** | **Alto** | `video-worker/src/index.js:11,91-108`; `video-worker/src/processor.js:59-62` | Polling fixo de 500 ms ocioso + vídeo malformado longo/8K enviado ao FFmpeg. | 5M–10M RPCs/mês no Supabase mesmo ocioso; travamento de slot do worker. | Backoff ocioso (`500ms → 5s`) no worker e checagem de duração/resolução máxima após `probeVideo`. | Código |
| **ABU-13** | **Alto** | `src/app/api/admin/*/route.js`; `src/lib/adminRouteAuth.js:10-57`; `src/app/api/admin/branding/route.js:47-69` | Flood com `Bearer` inválido em `/api/admin/*` chama `auth.getUser(token)` antes do rate limit; `GET /branding` sem RL. | Saturação de Auth API e abuso de leitura administrativa. | Pré-rate-limit por IP antes de `exigirSuperAdminApi()` e adicionar rate limit em `GET /api/admin/branding`. | Código |
| **ABU-14** | **Alto** | `src/lib/r2Storage.js:37-45`; `video-worker/src/storage.js:49-53`; `src/lib/supabaseAdmin.js:27-32` | Lentidão no R2 ou Supabase mantém função serverless presa até timeout máximo. | Consumo elevado de GB-seconds na Vercel e slots travados no worker. | Configurar `requestHandler` com `requestTimeout` / `connectionTimeout` no `S3Client` e `AbortSignal.timeout` no `fetch` do Supabase. | Código |
| **ABU-15** | **Médio** | `src/app/entrar/page.jsx:206-207`; `src/app/redefinir-senha/page.jsx:73-76` | Mensagens cruas do Supabase Auth (`User already registered`, etc.) permitem enumeração de e-mails. | Descoberta de contas de gestores/atletas para ataques direcionados. | Mapear erros de auth para mensagens genéricas padronizadas no cliente. | Código |
| **ABU-16** | **Médio** | `src/components/AppHeader.jsx:40-92`; `src/app/perfil/page.jsx:175-196` | `getUser()` + `onAuthStateChange(INITIAL_SESSION)` executam `carregarPapel()` e query `arenas` em duplicidade. | 2x–3x mais chamadas ao Supabase Auth e Postgres por navegação autenticada. | Deduplicar leitura inicial no `AppHeader` e ignorar `TOKEN_REFRESHED` se `user.id` não mudou. | Código |
| **ABU-17** | **Médio** | `src/app/api/replays/[replayId]/playback/route.js:15-158`; `download/route.js:111-128` | 4 operações por playback sem cache de metadados; `incrementar_visualizacao` sem `after()`; fallback legado usa egress Supabase. | Egress pago no Supabase Storage e latência/carga desnecessária no banco. | Cachear metadados do replay no Redis (30–60 s) e mover `incrementar_visualizacao` para `after()`. | Código |
| **ABU-18** | **Médio** | `src/app/api/totem/replays/route.js:236-240`; `heartbeat/route.js:138,224-403` | Retry de totem duplica replay/job; claim de comando sem checar rows afetadas; 5–7 queries por heartbeat; body sem teto. | Duplicação de transcodificação FFmpeg, execução dupla de comandos e carga excessiva no DB. | `UNIQUE` parcial em `replays(raw_key)`, checar retorno no claim de comando, limitar `Content-Length` e consolidar queries. | Código (SQL + API) |
| **ABU-19** | **Médio** | `src/components/ImageUploadField.jsx:54-61`; `src/app/dashboard/page.jsx:401-408`; `003_roles_noc.sql:279-291` | Gestor troca logos repetidamente acumulando órfãos em `midia-arenas` ou envia JSON `patrocinadores` gigante. | Crescimento sem controle de storage e bloat na linha da arena. | Remover arquivo anterior ao substituir e impor `CHECK (pg_column_size(patrocinadores) <= 16384)` no Postgres. | Código (UI + SQL) |
| **ABU-20** | **Médio** | `scripts/totem/foxreplay-netguard.sh:55,84,93`; `foxreplay-syshelper.sh:176,184`; `totem_fox.py:481-559,2148-2215` | `curl -k` + `date -u -s` como root; `ping` de `cam_host` sem `_validar_ip_privado` nem `--`; `rtsp_url` sem validação local. | Spoofing de relógio em LAN hostil e risco de argumento malformado em CLI. | Validar `cam_host` com `_validar_ip_privado` + `--` no `ping`, validar esquema `rtsp_url` e evitar `curl -k` para ajustar relógio. | Código (Edge) |
| **ABU-21** | **Baixo** | `src/app/api/platform/branding/route.js:9-35`; `src/lib/platformBranding.js:9-88` | Cache em `globalThis` não propaga invalidação entre lambdas; query string arbitrária fura cache CDN. | Inconsistência temporária de logo e bypass de `s-maxage` no endpoint público. | Usar `redisCache.js` em `platformBranding.js`, adicionar rate limit na rota e ignorar query strings na Cloudflare. | Código + Painel |
| **ABU-22** | **Baixo** | `src/app/api/auth/change-password/route.js:13-29`; `cache/revalidate-arena/route.js:15-30`; `src/app/ativar/page.jsx:114-118`; `api/admin/arenas/route.js:1071-1126` | Falta checagem de `Origin` em mutações autenticadas; `/ativar` pula auditoria NOC; `DELETE /arenas` síncrono sem teto. | Superfície residual de CSRF, lacuna de auditoria e risco de timeout em exclusão de arena grande. | Aplicar `validarOrigemMutacaoAdmin`, migrar `/ativar` para `POST /api/admin/dispositivos/pair` e mover expurgo pesado para lote/background. | Código |
| **ABU-23** | **Baixo** | `video-worker/src/index.js:15,51-60`; `src/app/api/admin/*/route.js`; `src/app/{page.js,sitemap.js}` | `/health` sem auth quando `HEALTH_TOKEN` vazio; mensagens citando tabelas/migrações; `public_arenas` sem `.limit()`. | Exposição de métricas operacionais do worker e pistas de schema interno. | Exigir `HEALTH_TOKEN` se `HEALTH_HOST !== '127.0.0.1'`, genericizar erros admin e adicionar `.limit(1000)` em `public_arenas`. | Código |

---

## 5. Plano em Lotes Seguros

### Lote 1 — Bloqueios Críticos e Baixo Risco de UX
- **Escopo:**
  1. Pinagem de `remotePatterns` e CSP em `next.config.mjs` (usar hostnames exatos derivados de `NEXT_PUBLIC_SUPABASE_URL` e `R2_PUBLIC_URL`, removendo `**.supabase.co` / `**.r2.dev`, e definir `minimumCacheTTL: 2678400`).
  2. Curto-circuito em `src/proxy.js`: executar `updateSession()` apenas nas rotas protegidas (`/admin`, `/ativar`, `/dashboard`) ou quando houver cookie de sessão em rotas de auth/perfil, eliminando chamadas ao Supabase Auth em páginas públicas e 404s.
  3. Rate limit por IP **antes** da autenticação nas 4 rotas `/api/totem/*` e nas rotas `/api/admin/*`.
  4. Nova migração `supabase/migrations/023_anti_abuse_rls_and_quotas.sql`: revogar `SELECT` de `anon` em `replay_exports` e `arena_branding_versions`, criar trigger limitando `favoritos` (ex.: máx. 100 por usuário) e `CHECK` de tamanho em `arenas.patrocinadores`.
  5. Normalizar mensagens de erro em `src/app/entrar/page.jsx` e `src/app/redefinir-senha/page.jsx` para eliminar enumeração de usuários.
  6. Validar `isValidUuid(arenaId)` no início de `src/app/arena/[arenaId]/page.jsx` (retornando `notFound()` antes de consultar Redis/Supabase).
- **Risco de UX:** Muito baixo (transparente para atletas, gestores e totens legítimos).
- **Verificação:** `npm run lint`, `npm run build`, teste de login/cadastro/reset, `/arena/<uuid>`, `/arena/invalido` (404 imediato) e heartbeat de totem.

### Lote 2 — Rate Limit Distribuído, Cotas, Anti-Bot e Idempotência
- **Escopo:**
  1. Integrar Cloudflare Turnstile no fluxo `/entrar` (login, cadastro e recuperar senha) + validação server-side e bucket duplo (IP + hash do e-mail) em `POST /api/auth/forgot-password`.
  2. Adicionar modo `failClosed: true` em `src/lib/rateLimit.js` para rotas caras (`export`, `forgot-password`, `totem/pair`) em produção e rate-limit nos logs de falha do Upstash.
  3. Blindar `POST /api/replays/[replayId]/export` e `src/lib/exportQueue.js`: backpressure global para fila `manual` (ex.: máx. 40 pendentes/processando), circuit breaker diário no Redis e cooldown de 5 min para re-enfileirar status `failed`.
  4. Blindar `POST/GET /api/totem/pair`: teto global de pareamentos `pendente` simultâneos (ex.: 200) e `UPDATE ... WHERE status='vinculado' RETURNING` atômico no `GET`.
  5. Idempotência em `POST /api/totem/replays` (`UNIQUE` parcial em `raw_key`) e claim atômico validado em `POST /api/totem/heartbeat`.
  6. Timeouts explícitos em `r2Storage.js`, `video-worker/src/storage.js` e `supabaseAdmin.js`; teto de duração/resolução no `video-worker/src/processor.js`; batching (`LIMIT 500`) em `expurgar_replays_antigos()`.
- **Risco de UX:** Baixo (Turnstile invisível/managed só desafia tráfego suspeito; cotas altas não afetam uso real).
- **Verificação:** `npm run lint`, `npm run build`, simulação de `429` em rotas protegidas, teste de exportação e pareamento.

### Lote 3 — Cache/ISR, Performance e Refinamentos Operacionais
- **Escopo:**
  1. Adicionar `export const revalidate = 30` em `src/app/arena/[arenaId]/page.jsx` + cache Redis curto (15–30 s) da primeira página de replays do dia e cache negativo curto.
  2. Migrar `src/lib/platformBranding.js` de `globalThis` para `redisCache.js` e adicionar rate limit em `GET /api/platform/branding`; cachear metadados em `GET /api/replays/[replayId]/playback` e mover `incrementar_visualizacao` para `after()`.
  3. Deduplicar `getUser()` / queries `arenas` em `src/components/AppHeader.jsx`.
  4. Implementar backoff exponencial ocioso no `video-worker/src/index.js` (`500 ms → 1 s → 2 s → 5 s`).
  5. Consolidar queries no `POST /api/totem/heartbeat`, limpar imagem antiga em `midia-arenas`, paginar `favoritos` em `/perfil`, exigir `HEALTH_TOKEN` quando `HEALTH_HOST !== '127.0.0.1'` e endurecer scripts do totem (`totem_fox.py`, `foxreplay-netguard.sh`, `foxreplay-syshelper.sh`).
- **Risco de UX:** Baixo (melhora latência percebida e reduz custo de banco/worker).
- **Verificação:** `npm run lint`, `npm run build`, `python -m py_compile scripts/totem/totem_fox.py` e checagem do `video-worker`.

---

## 6. Checklist de Painel / Infraestrutura (Fora do Código)

### Cloudflare (DNS / WAF / R2)
- [ ] Garantir proxy laranja ativado no domínio principal (`www.foxreplay.com.br`) para que o WAF filtre bots antes de atingir a Vercel.
- [ ] Ativar **Bot Fight Mode** (ou *Super Bot Fight Mode*) e regras gerenciadas de WAF.
- [ ] Criar **Rate Limiting Rules na borda** (retornando 429 antes da Vercel) para: `/api/replays/*/export`, `/api/auth/*`, `/api/totem/pair` e `/_next/image`.
- [ ] Configurar regra de cache/transformação ignorando query strings arbitrárias em `/api/platform/branding`.
- [ ] Configurar **R2 Lifecycle Rule** no bucket: expirar uploads multipart incompletos após 1 dia e definir limpeza de objetos órfãos em `raw/` compatível com a política de retenção/favoritos.
- [ ] Ativar alertas de uso/operações Classe A/B e armazenamento no painel do Cloudflare R2.

### Vercel
- [ ] Habilitar **Vercel Firewall** com regras de rate limit na borda para `/api/*` e `/_next/image`, deixando *Attack Challenge Mode* pronto para mitigação rápida.
- [ ] Ativar **Spend Management** com alertas em `50%`, `75%` e `90%` do orçamento mensal (e pausa automática ou webhook se disponível no plano).
- [ ] Confirmar que `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `CRON_SECRET`, `APP_URL` e `R2_*` estão configuradas corretamente no ambiente **Production**.
- [ ] Revisar métricas de *Image Optimization* e definir `maxDuration` explícito nas rotas de API para evitar execuções presas.

### Supabase
- [ ] Ligar **Captcha Protection (Cloudflare Turnstile)** em *Authentication → Attack Protection*.
- [ ] Revisar **Auth Rate Limits** (e-mails/hora, cadastros por IP, refresh de token e verificação OTP).
- [ ] Configurar **Custom SMTP** (ex.: Resend/Postmark) com limite diário rígido de envios para evitar conta bloqueada ou custo inesperado de e-mail.
- [ ] Ativar **Spend Cap** / alertas de faturamento para *Egress*, *MAUs*, *Database Size* e *Storage Egress*.
- [ ] Confirmar que todas as migrações `001` a `022` (especialmente `010`, `011`, `012`, `013`, `017`, `020`) estão aplicadas no banco de produção.

### Upstash Redis
- [ ] Confirmar instância dedicada de produção conectada às variáveis `UPSTASH_REDIS_REST_*` na Vercel.
- [ ] Configurar alerta diário de comandos e **Max Daily Budget** compatível com o tráfego esperado (evitando que o rate limit caia no fallback em memória sob pico).

### VPS / Video Worker (Docker)
- [ ] Manter `HEALTH_HOST=127.0.0.1` ou configurar `HEALTH_TOKEN` forte caso o `/health` seja exposto atrás de proxy/VPN.
- [ ] Definir limites de recursos (`cpus`, `mem_limit`, `pids_limit`) no `docker-compose.yml` e rotação de logs (`max-size: 10m`, `max-file: 3`).

### Provedores de IA
- [ ] *Não aplicável no momento* (nenhuma API de LLM/IA/RAG configurada no repositório). Caso venha a ser adicionada no futuro: exigir autenticação obrigatória, definir hard budget cap mensal na conta do provedor, `max_tokens` + `maxLength` estritos e circuit breaker diário no Redis antes do deploy.

### Alertas de Orçamento e Monitoramento
- [ ] Configurar alertas de custo em `50%`, `80%` e `100%` na Vercel, Supabase, Cloudflare e Upstash.
- [ ] Monitorar diariamente picos de HTTP `401`/`429`/`5xx`, crescimento da fila `video_jobs` (`pending`/`processing`) e contagem de linhas em `pareamentos` e `favoritos`.
