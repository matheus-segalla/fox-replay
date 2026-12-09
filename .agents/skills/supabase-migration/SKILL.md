---
name: supabase-migration
description: Criar e revisar migrações SQL incrementais do Fox Replay em supabase/migrations/, políticas RLS, funções SECURITY DEFINER, buckets Storage e views públicas. Acione ao alterar tabelas, índices, RPCs, permissões ou retenção no PostgreSQL/Supabase.
---

# Checklist de Migrações Supabase — Fox Replay

## 1. Convenção de Nome e Imutabilidade (AUD-13)
- **Nunca edite** migrações já aplicadas (`001`..`009`) nem scripts arquivados em `legacy/`.
- Crie um novo arquivo sequencial em `supabase/migrations/NNN_descricao_curta.sql` (próximo número disponível após `009_security_lote2_storage_rtsp.sql`).
- Escreva SQL **100% idempotente** (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS` + `CREATE POLICY`, `ON CONFLICT (...) DO UPDATE`).
- Inclua cabeçalho com versão, escopo/achado (`AUD-XX`) e atualize a lista ordenada em `supabase/migrations/README.md`.

## 2. RLS Restrita e Storage (AUD-04, AUD-07)
- Ative `ALTER TABLE public.<tabela> ENABLE ROW LEVEL SECURITY;` em toda tabela criada.
- Proibido criar políticas `FOR ALL USING (true)` ou `INSERT`/`UPDATE`/`DELETE` para `anon`.
- Nunca conceda `SELECT USING (true)` a `anon` em tabelas que contenham segredos ou colunas operacionais (`dispositivos.token_autenticacao`, `dispositivos.camera_url`, `replays.raw_video_url`, `replays.raw_key`, `replays.erro_processamento`, `arenas.usuario_id`, `arenas.plano_nome`, `arenas.limite_quadras`, `video_jobs`, `totem_logs`, `totem_commands`).
- Em `storage.buckets` (`replays`, `midia-arenas`), defina sempre `file_size_limit` (ex.: `104857600` = 100 MB em `replays`) e `allowed_mime_types` sem alterar inadvertidamente o atributo `public` em `ON CONFLICT DO UPDATE`.

## 3. Funções `SECURITY DEFINER` Seguras (AUD-01, AUD-12, AUD-23)
- Toda função `SECURITY DEFINER` **deve** declarar `SET search_path = public`.
- No PostgreSQL/Supabase, funções novas concedem `EXECUTE` a `PUBLIC` por padrão. Sempre inclua na mesma migração:
  ```sql
  REVOKE ALL ON FUNCTION public.<nome>(<tipos_parametros>) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.<nome>(<tipos_parametros>) TO service_role;
  ```
- Exceção controlada para RPCs chamadas pelo cliente autenticado (ex.: `vincular_totem_por_codigo`, `obter_metricas_arena*`, `listar_status_totens_arena`): revogue `PUBLIC, anon`, conceda `EXECUTE TO authenticated` e valide `auth.uid() IS NOT NULL` + `public.is_super_admin()` (ou vínculo da arena ao usuário) logo no início do bloco `BEGIN`.
- Não conceda `EXECUTE` a `anon` em RPCs de escrita/incremento sem proteção contra abuso (prefira Route Handler com rate limit).
- Preserve assinaturas/retornos esperados pelo app e worker: `expurgar_replays_antigos()` deve continuar retornando `raw_key` e `export_keys`; `claim_next_video_job(TEXT, INTEGER)` e `heartbeat_video_job(UUID, TEXT)` são exclusivos de `service_role`.

## 4. Validação de UUID e Inputs no Banco (AUD-12, AUD-21)
- Tipifique identificadores como `UUID` (nunca `TEXT`) e cheque existência na tabela referenciada (`IF NOT EXISTS (SELECT 1 FROM ...)`) antes de mutações.
- Qualquer RPC que grave `camera_url` deve replicar a validação de `validarUrlRtsp`: `CHAR_LENGTH <= 512`, regex `^rtsps?://.+` e bloqueio de `[[:space:][:cntrl:]"']`.
- Normalize e limite entradas textuais (`TRIM`, `NULLIF`, checagem de comprimento/regex) antes de `INSERT`/`UPDATE`.

## 5. Views Públicas e Projeção de Colunas (AUD-07, AUD-19)
- Ao adicionar ou renomear colunas em `arenas`, `quadras` ou `replays`, revise views públicas (`public_arenas`, `public_replays`) e consultas públicas para expor **somente** colunas necessárias ao atleta.
- Nunca inclua `raw_video_url`, `raw_key`, `video_metadata`, `erro_processamento`, `usuario_id`, `plano_nome` ou `limite_quadras` em views acessíveis por `anon`.
- Defina `WITH (security_invoker = true)` em views que devam respeitar RLS do chamador e explicite `REVOKE ALL` / `GRANT SELECT`.
