# FOX Replay — Video Worker (FFmpeg)

Worker dedicado para processar os replays brutos enviados pelos totens Raspberry Pi (single ou multi-câmera), aplicando o template vertical 9:16 (`1080x1920`), logos da arena e patrocinadores, normalização estrita **H.264 High@4.1 30fps CFR + faststart** e validação automática com `ffprobe`.

## Pré-requisitos
1. Execute as migrações sequenciais em `supabase/migrations/` (incluindo `014_fast_download_priority_queue.sql` e `016_multi_camera_host_metadata.sql`) no SQL Editor do Supabase.
2. Copie `.env.example` para `.env` e configure as variáveis de ambiente:
   - `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`
   - Credenciais do Cloudflare R2 (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`)

## Tuning Recomendado (Operação Multi-Câmera)
Para absorver rajadas de 2–4 uploads simultâneos por Raspberry Pi sem atrasar downloads manuais (`MANUAL priority=100` sobre `PRERENDER priority=10`):

- **Video Worker (`.env` em VPS com ≥ 4 vCPU):**
  - `WORKER_CONCURRENCY=2` (auto-calcula `FFMPEG_THREADS=Math.floor(vCPU / WORKER_CONCURRENCY)`; use `1` em VPS com 1–2 vCPU)
  - `POLL_INTERVAL_MS=500`
  - `FFMPEG_PRESET=superfast`
  - `FFMPEG_CRF=23`
- **Web App Next.js (Vercel / servidor web):**
  - `AUTO_PRERENDER_MAX_PENDING=30` (eleva o teto de backpressure da fila `PRERENDER` mantendo prioridade imediata para cliques manuais em "Baixar Replay")

## Rodar localmente (com Node 22+ e FFmpeg instalados)
```bash
cd video-worker
npm install
npm start
```

## Deploy via Docker Compose (VPS / Railway / Fly.io)
```bash
cd video-worker
docker compose up -d --build
```
