# Fox Replay — Retenção LGPD, Lifecycle Rules e CORS no Cloudflare R2

Este documento descreve a operação de retenção de mídia em conformidade com a **LGPD (Lei nº 13.709/2018)**, as **Object Lifecycle Rules** recomendadas no bucket privado do **Cloudflare R2**, a política de **CORS** para streaming eficiente em redes móveis (Range/206) e as diretrizes de **transparência publicitária (Art. 36 do CDC)**.

---

## 1. Política de Retenção e Fluxo Atual (`/api/cron/expurgo`)

| Categoria de Dado / Objeto | Prefixo / Tabela | Prazo de Retenção | Mecanismo de Expurgo |
| :--- | :--- | :--- | :--- |
| Replays gerais da quadra (não favoritados) | `raw/`, `exports/`, tabela `replays` | **5 dias corridos** | Cron diário `GET/POST /api/cron/expurgo` (`expurgar_replays_antigos()` + `removerArquivosReplays()`) |
| Replays favoritados na conta do atleta | `raw/` (atual) / `favorites/` (alvo futuro), tabela `favoritos` | Enquanto salvo na conta (ou até exclusão LGPD) | Preservado pela RPC `expurgar_replays_antigos()` |
| Vídeos exportados 9:16 sob demanda | `exports/` | **7 dias** (regeneráveis a partir do `raw`) | Cron + R2 Lifecycle Rule `expire-exports-7d` |
| Uploads multipart incompletos | Bucket inteiro | **1 dia** | R2 Lifecycle Rule `abort-incomplete-multipart-1d` |
| Logs de telemetria dos totens | Tabela `totem_logs` | **30 dias** (`TOTEM_LOGS_RETENTION_DAYS`) | Cron `/api/cron/expurgo` |
| Sessões de pareamento / jobs concluídos | `pareamentos` / `video_jobs` | **24 horas** / **7 dias** | Cron `/api/cron/expurgo` |

---

## 2. Cloudflare R2 — Object Lifecycle Rules

Acesse o painel da Cloudflare em **R2 Object Storage → `<seu-bucket>` → Settings → Object lifecycle rules** e configure as regras abaixo na ordem indicada.

### Regra 1 (Imediata e obrigatória): `abort-incomplete-multipart-1d`
Remove fragmentos de uploads interrompidos (ex.: queda de 4G/Wi-Fi no totem), evitando cobrança silenciosa de armazenamento órfão.

- **Rule name:** `abort-incomplete-multipart-1d`
- **Prefix:** *(vazio — aplica-se a todo o bucket)*
- **Action:** `Abort incomplete multipart uploads`
- **After:** `1 day`

### Regra 2 (Imediata e segura): `expire-exports-7d`
Remove arquivos de exportação 9:16 gerados sob demanda pelo `video-worker`. Como qualquer exportação pode ser regerada a partir do vídeo `raw` caso o replay ainda exista, esta regra é 100% segura mesmo para vídeos favoritados.

- **Rule name:** `expire-exports-7d`
- **Prefix:** `exports/`
- **Action:** `Delete uploaded objects`
- **After:** `7 days`

### Regra 3 (Estratégia para `raw/` preservando favoritos — ATENÇÃO)
> **NÃO ative uma Lifecycle Rule cega no prefixo `raw/` no estado atual da arquitetura.**

- **Por quê:** hoje, o cron `/api/cron/expurgo` já consulta `expurgar_replays_antigos()` no Supabase, apaga **apenas** os replays não favoritados com mais de 5 dias e chama `removerArquivosReplays()` para deletar os respectivos `raw_key` e `export_keys` no R2.
- **Risco de lifecycle cego em `raw/`:** como os replays favoritados por atletas também residem atualmente sob o prefixo `raw/`, ativar `expire-raw-7d` diretamente apagaria vídeos salvos permanentemente pelos atletas após 7 dias.
- **Padrão recomendado para ativar `expire-raw-7d` no futuro (rede de segurança contra objetos órfãos):**
  1. Ao favoritar um lance (ou em rotina diária), copiar o objeto `raw/<arena>/<replay>.mp4` para o prefixo dedicado `favorites/<arena>/<replay>.mp4` (`CopyObjectCommand` no R2) e atualizar `raw_key` no registro de `replays`.
  2. Garantir que novos downloads/playback leiam `raw_key` normalmente (sem impacto para o cliente).
  3. Após confirmar que 100% dos favoritos residem em `favorites/`, ativar a regra de fallback:
     - **Rule name:** `expire-raw-7d`
     - **Prefix:** `raw/`
     - **Action:** `Delete uploaded objects`
     - **After:** `7 days`

### Resumo JSON de Referência (API / Wrangler / Terraform)

```json
{
  "rules": [
    {
      "id": "abort-incomplete-multipart-1d",
      "enabled": true,
      "conditions": {
        "prefix": ""
      },
      "abortMultipartUploadsTransition": {
        "condition": {
          "type": "Age",
          "maxAge": 86400
        }
      }
    },
    {
      "id": "expire-exports-7d",
      "enabled": true,
      "conditions": {
        "prefix": "exports/"
      },
      "deleteObjectsTransition": {
        "condition": {
          "type": "Age",
          "maxAge": 604800
        }
      }
    }
  ]
}
```

---

## 3. Política de CORS Recomendada no Cloudflare R2

Em **R2 → `<seu-bucket>` → Settings → CORS Policy**, configure a política abaixo para garantir:
- **Reprodução por `Range` (`206 Partial Content`)** rápida em mobile 4G (Safari iOS / Chrome Android).
- **Uploads diretos `PUT`** via URL pré-assinada a partir dos totens e do painel administrativo.
- Restrição explícita às origens oficiais do Fox Replay (substitua ou acrescente o domínio de staging, se houver).

```json
[
  {
    "AllowedOrigins": [
      "https://www.foxreplay.com.br",
      "https://foxreplay.com.br"
    ],
    "AllowedMethods": [
      "GET",
      "HEAD",
      "PUT"
    ],
    "AllowedHeaders": [
      "Range",
      "Content-Type",
      "Content-Length"
    ],
    "ExposeHeaders": [
      "Content-Range",
      "Accept-Ranges",
      "Content-Length",
      "ETag"
    ],
    "MaxAgeSeconds": 86400
  }
]
```

> **Dica de verificação:** após aplicar o CORS, teste uma URL assinada de playback com `curl -I -H "Range: bytes=0-1023" "<URL_ASSINADA>"` e confirme HTTP `206 Partial Content`, `Accept-Ranges: bytes` e `Content-Range`.

---

## 4. Transparência Publicitária (CDC — Art. 36)

De acordo com o **Art. 36 do Código de Defesa do Consumidor (Lei nº 8.078/1990)**, a publicidade deve ser veiculada de forma que o consumidor a identifique fácil e imediatamente como tal:

1. **Nos Termos de Uso (`/termos`):** explicitar que os vídeos exportados podem conter a marca da FOX REPLAY, da Arena Parceira e dos patrocinadores locais apoiadores da arena.
2. **Na interface web (`/jogada`):** sempre que houver patrocinadores ativos configurados pela arena, identificá-los com rótulo transparente (ex.: *"Apoio da Arena • Patrocinadores"*), distinguindo claramente apoio comercial do conteúdo do replay.
3. **Na sinalização física da quadra (`QrPrintFlyer.jsx` e placas):** informar de forma visível a existência da gravação sob demanda de 30s, o prazo de retenção de 5 dias e o endereço `foxreplay.com.br/privacidade` para solicitações de remoção LGPD.

---

## 5. Checklist de Revisão Operacional antes do Deploy

- [ ] Definir variáveis de ambiente legais em produção (Vercel), caso deseje exibir CNPJ e endereço físico completos:
  - `NEXT_PUBLIC_LEGAL_RAZAO_SOCIAL`
  - `NEXT_PUBLIC_LEGAL_CNPJ`
  - `NEXT_PUBLIC_LEGAL_ENDERECO`
  - `NEXT_PUBLIC_DPO_EMAIL`
  - `NEXT_PUBLIC_WHATSAPP_SUPORTE`
- [ ] Verificar se o cron diário `/api/cron/expurgo` está agendado e retornando HTTP `200`.
- [ ] Aplicar no painel Cloudflare R2 as regras `abort-incomplete-multipart-1d` e `expire-exports-7d`.
- [ ] Aplicar a política de CORS acima no bucket R2.
- [ ] Confirmar que `raw/` **não** possui regra de expiração cega antes da migração de favoritos para `favorites/`.
