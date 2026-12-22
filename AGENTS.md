# Fox Replay — Regras do Projeto

## Stack e Versões Reais
- **Web App (`package.json`)**: Next.js `^16.4.6` (App Router, JS/JSX, `reactCompiler: true` via `babel-plugin-react-compiler` `1.0.0`, CSP/headers em `next.config.mjs`), React / React DOM `19.2.4`, Tailwind CSS `^4` (`@tailwindcss/postcss` `^4`), `@supabase/supabase-js` `^2.106.2`, `@aws-sdk/client-s3` e `@aws-sdk/s3-request-presigner` `^3.1182.0` (Cloudflare R2), `sharp` `^0.35.6`, `qrcode.react` `^4.2.0`, ESLint `^9` (`eslint-config-next` `^16.4.6`).
- **Video Worker (`video-worker/package.json`, `Dockerfile`)**: Node.js `>=22.0.0` (`node:22-bookworm-slim`, ESM), `ffmpeg`, `@supabase/supabase-js` `^2.106.2`, `@aws-sdk/client-s3` `^3.1182.0`, `sharp` `^0.33.5`.
- **Totem / Kiosk (`scripts/totem/`)**: Python 3 (`#!/usr/bin/env python3`, Raspberry Pi OS 3B+/4/5) com `requests`, `pyserial`, `gpiozero`, `ffmpeg`, `chromium-browser` e `display.html` servido em `127.0.0.1:8080`.

## Mapa do Repositório
- `src/`: `app/` (páginas `admin`, `arena`, `ativar`, `cadastro`, `dashboard`, `entrar`, `jogada`, `login`, `para-arenas`, `perfil` e Route Handlers `api/{admin,cron,replays,totem}`), `components/`, `lib/` (`brandingService.js`, `r2Storage.js`, `rateLimit.js`, `totemAuth.js`, `uploadLimits.js`, `validators.js`, `supabase.js`, `supabaseAdmin.js`).
- `video-worker/`: `src/` (`index.js`, `worker.js`, `processor.js`, `branding.js`, `storage.js`, `validator.js`, `logger.js`), `Dockerfile`, `docker-compose.yml`, `assets/`.
- `scripts/totem/`: `totem_fox.py`, `display.html`, `install_totem.sh`, `config.example.json`, `arduino_botao_fox/`.
- `supabase/`: `migrations/` (`001` a `012`, sequenciais e idempotentes) e `scripts/` (`criar_admin.sql`, `alterar_senha_admin.sql`). Scripts antigos em `legacy/` (não executar).

## Comandos
- Dev web: `npm run dev`
- Lint web: `npm run lint`
- Build web: `npm run build`
- Worker local: `cd video-worker && npm start` (ou `docker compose up --build`)
- Sintaxe Python do totem: `python3 -m py_compile scripts/totem/totem_fox.py` (Windows: `python -m py_compile scripts/totem/totem_fox.py`)

## Invariantes Obrigatórias (baseadas em `SECURITY_AUDIT.md`)
1. **Migrações SQL (AUD-13)**: Nunca edite arquivos `.sql` já aplicados em `supabase/migrations/` nem scripts em `legacy/`. Sempre crie nova migração incremental sequencial (`013_*.sql`, etc.) e atualize `supabase/migrations/README.md`.
2. **Funções `SECURITY DEFINER` (AUD-01, AUD-12)**: Sempre declare `SET search_path = public` e explicite `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` + `GRANT EXECUTE ... TO service_role` (ou `authenticated` somente quando validar `auth.uid()` / `public.is_super_admin()` no corpo).
3. **Sessão no servidor (AUD-08)**: Em Route Handlers, middleware/proxy e Server Components, valide sessão sempre com `supabase.auth.getUser()`, nunca `getSession()`.
4. **Compatibilidade com totens em campo**: Mudanças em `/api/totem/{pair,heartbeat,upload-url,replays}` devem manter compatibilidade retroativa com versões antigas de `totem_fox.py` (ex.: campos novos opcionais), salvo quebra autorizada explicitamente.
5. **Segredos e credenciais RTSP (AUD-10, AUD-11)**: Nunca logue nem retorne em APIs ou DOM `token_autenticacao` completo nem credenciais `camera_url` (`rtsp://user:pass@`).
6. **SSRF, uploads e mídia privada (AUD-02, AUD-03, AUD-04, AUD-07)**:
   - Nunca faça `fetch()` server-side sem allowlist de origem (`NEXT_PUBLIC_SUPABASE_URL` / `midia-arenas`, `R2_PUBLIC_URL`), `redirect: 'error'`, validação de MIME e limite de bytes (`5 MB` para imagens).
   - Valide `export_profile` por allowlist estrita e limites de upload via `src/lib/uploadLimits.js` (`50 KB`–`100 MB` MP4; até `2 MB` thumbnail).
   - Nunca exponha `raw_video_url` ou `raw_key` em consultas públicas `anon`.

## Verificação Obrigatória
- Após editar código Next.js em `src/`: rode `npm run lint` e `npm run build`.
- Após editar `scripts/totem/totem_fox.py`: rode `python3 -m py_compile scripts/totem/totem_fox.py` (ou `python -m py_compile`).
- Antes de edições grandes (>3 arquivos) ou mudanças de banco/auth: apresente o plano e aguarde aprovação.
- Nunca invente nomes de tabelas, colunas ou variáveis de ambiente — confira em `supabase/migrations/`, `src/` ou `video-worker/`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
