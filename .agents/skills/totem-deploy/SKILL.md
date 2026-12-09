---
name: totem-deploy
description: Editar, revisar ou preparar deploy do daemon Edge (scripts/totem/totem_fox.py), TV Kiosk (scripts/totem/display.html), instalador (install_totem.sh) e compatibilidade com rotas /api/totem/*. Acione ao mexer no Raspberry Pi, captura RTSP/FFmpeg, comandos NOC ou tela da quadra.
---

# Regras do Totem Edge & Kiosk — Fox Replay

## 1. Sanitização de Logs e Credenciais RTSP (AUD-10, AUD-11)
- Nunca imprima ou transmita URLs RTSP cruas (`rtsp://usuario:senha@...`). Todo texto vindo de `ffmpeg` (`_consumir_stderr_ffmpeg`), `journalctl` (comando remoto `logs`), `eventos[].detalhes` de `/api/totem/heartbeat` e `command_result.output` deve passar por `sanitizar_credenciais_rtsp()` / `_sanitizar_estrutura()` (`rtsps?://user:pass@` → `rtsp://***:***@`).
- Nunca grave chaves do Supabase no Raspberry Pi. O dispositivo autentica exclusivamente via `/api/totem/*` usando `token_autenticacao` salvo em `/etc/foxreplay/config.json` (permissão `0600`).
- Nunca logue `token_autenticacao` nem `pair_secret` no stdout, `journald` ou telemetria enviada ao NOC.

## 2. Compatibilidade com Raspberry Pi e Campo
- Target: Raspberry Pi 3B+, 4 e 5 (Raspberry Pi OS Lite/Desktop, Python 3). Restrinja dependências à stdlib + `requests`, mantendo `pyserial` e `gpiozero` opcionais atrás de `try/except ImportError` (suporte a bancada e `FOX_MODO_SIMULACAO=1`).
- Preserve o buffer circular MPEG-TS em RAM (`/dev/shm/fox_buffer`) para não desgastar o microSD, o descarte do segmento aberto em escrita, a fila offline em `/var/lib/foxreplay/pendentes` (teto `LIMITE_FILA_BYTES` = 2 GB) e os limites de vídeo (`MIN_VIDEO_BYTES = 50_000`, `MAX_VIDEO_BYTES = 100 MB`).
- Mantenha o microservidor HTTP local (`KioskHTTPHandler`) restrito a `127.0.0.1:8080`, servindo apenas `/display.html`, `/qrcode.min.js` e `/status.json`.
- Em `_executar_comando_remoto`, execute apenas ações explícitas na allowlist (`status`, `logs`, `restart_camera`, `reconnect_wifi`, etc.) com `subprocess.run([...])` (sem `shell=True`), `timeout` definido e `output` truncado (`[:8000]`).
- Qualquer alteração nas rotas `/api/totem/{pair,heartbeat,upload-url,replays}` deve preservar retrocompatibilidade com totens antigos em campo (ex.: tamanho esperado opcional em `upload-url`, conforme `src/lib/uploadLimits.js`).

## 3. Cuidados em `scripts/totem/display.html` (AUD-29)
- Priorize `/qrcode.min.js` local (baixado por `install_totem.sh` para `/opt/foxreplay/qrcode.min.js`), garantindo operação 100% offline.
- Ao manter fallback CDN (`cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js`), atribua obrigatoriamente `s.integrity = 'sha384-...'` (SRI) e `s.crossOrigin = 'anonymous'`.
- No polling de `/status.json`, evite chamadas sobrepostas: substitua `setInterval(atualizarTela, 1500)` solto por guarda `inFlight` ou encadeamento `setTimeout` no `finally` após o término da requisição.
- Preserve o retorno automático ao standby (`mostrarStandby`) após 90s — nunca retornar à tela de pareamento após o totem estar vinculado.

## 4. Permissões e Validação Obrigatória
- Em `scripts/totem/install_totem.sh`, nunca use `chmod 777`; mantenha `/etc/foxreplay` (`700`), `/etc/foxreplay/totem.env` (`600`), `/opt/foxreplay/totem_fox.py` (`750`), `/dev/shm/fox_buffer` e `/var/lib/foxreplay` (`750`) e `NoNewPrivileges=true` em `foxreplay.service`.
- Após qualquer edição em `scripts/totem/totem_fox.py`, valide a sintaxe com:
  ```bash
  python3 -m py_compile scripts/totem/totem_fox.py
  # Windows:
  python -m py_compile scripts/totem/totem_fox.py
  ```
- Se também alterar rotas `/api/totem/*`, rode `npm run lint` e `npm run build`.
