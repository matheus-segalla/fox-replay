# FOX Replay — Video Worker (FFmpeg)

Worker dedicado para processar os replays brutos enviados pelo Raspberry Pi 3, aplicando o template vertical 9:16 (`720x1280`), logos da arena e patrocinadores, normalização estrita **H.264 High@4.1 30fps CFR + faststart** e validação automática com `ffprobe`.

## Pré-requisitos
1. Execute as migrações em `supabase/migrations/` (especialmente `005_video_pipeline.sql` e `006_both_on_demand.sql`) no SQL Editor do Supabase.
2. Configure as variáveis de ambiente (veja `.env.example`):
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `WORKER_CONCURRENCY=2`

## Rodar localmente (com Node 20 + FFmpeg instalados)
```bash
cd video-worker
npm install
npm start
```

## Deploy via Docker (Railway / Fly.io / VPS)
```bash
docker build -t fox-video-worker ./video-worker
docker run -d --restart unless-stopped --env-file ./video-worker/.env fox-video-worker
```
