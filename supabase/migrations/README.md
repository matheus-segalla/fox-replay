# Migrações SQL do Supabase — Fox Replay

Este diretório contém as migrações versionadas e sequenciais do banco de dados PostgreSQL / Supabase.

## Ordem de Execução

### Ambiente novo (provisionamento do zero)
Execute no **SQL Editor** do Supabase exatamente nesta ordem:
1. `001_initial_schema.sql` — Tabelas base, índices e ativação de RLS (sem políticas permissivas legadas).
2. `002_security_scalability.sql` — RLS completo, triggers de cota, favoritos, RPCs iniciais e bucket `replays`.
3. `003_roles_noc.sql` — Perfis NOC Super Admin, pausa suave (`arenas.ativa`), heartbeat de totens e bucket `midia-arenas`.
4. `004_totem_logs.sql` — Tabela `totem_logs` e colunas de último erro em `dispositivos`.
5. `005_video_pipeline.sql` — Fila assíncrona `video_jobs` e colunas de pipeline em `replays`.
6. `006_both_on_demand.sql` — Arquitetura `both_on_demand` (`arena_branding_versions`, `replay_exports`, `expurgar_replays_antigos` com `raw_key` e `export_keys`).
7. `007_noc_commands.sql` — Tabela `totem_commands` para comandos remotos no NOC `/admin`.
8. `008_security_claim_video_job.sql` — Hardening de permissões (`REVOKE`/`GRANT`) da RPC `claim_next_video_job` (AUD-01).
9. `009_security_lote2_storage_rtsp.sql` — Limite de tamanho/MIME no bucket `replays`, índice `idx_totem_logs_criado_em` e validação estrita de URL RTSP em `vincular_totem_por_codigo` (AUD-04, AUD-05, AUD-12).
10. `010_security_lote3_public_views_rls.sql` — Views públicas `public_arenas` e `public_replays`, bloqueio de leitura `anon` nas tabelas base `arenas`/`replays` e bucket `replays` privado (AUD-07).
11. `011_security_lote3_device_tokens.sql` — Armazenamento de hash SHA-256 (`token_hash`) e `token_sufixo` em `dispositivos`, limpeza de tokens em texto claro e atualização das RPCs `vincular_totem_por_codigo` e `validar_totem` (AUD-10).
12. `012_security_lote4b_rpcs.sql` — RPC `admin_buscar_usuario_por_email` restrita a `service_role` e revogação de `anon`/`authenticated` em `incrementar_visualizacao` e `incrementar_download` (AUD-22, AUD-23).
13. `013_performance_indexes.sql` — Índices compostos e parciais para listagem de arenas ativas, quadras por arena, feed de replays prontos, comandos NOC pendentes e favoritos do atleta (Auditoria V2 / TASK-05).
14. `014_fast_download_priority_queue.sql` — Fila priorizada em `video_jobs` (`priority`, `trigger_source`, índice parcial `idx_video_jobs_priority_pending` e ordenação priorizada em `claim_next_video_job`) (FAST_DOWNLOAD_PLAN / TASK-01).
15. `015_totem_ota_version.sql` — Colunas `daemon_version` e `daemon_sha256` em `dispositivos` para rastreamento de versão e atualização OTA da frota pelo NOC `/admin`.
16. `016_multi_camera_host_metadata.sql` — Colunas opcionais `host_id`, `canal_indice` e `gpio_pin` + índice parcial `idx_dispositivos_host_id` em `dispositivos` para agrupamento de totens multi-câmera (`MULTI_CAMERA_PI3_PLAN` / `TASK-01`).
17. `017_noc_scalability_and_audit.sql` — Índices de performance em `dispositivos` e `totem_commands`, tabela `admin_audit_logs` (trilha imutável NOC/LGPD), RPC `admin_buscar_usuarios_por_ids` (elimina N+1 na Auth API) e RPCs `admin_noc_resumo_global` / `admin_noc_listar_arenas` para paginação, filtros e ordenação por criticidade server-side no `/admin`.
18. `018_fix_noc_listar_arenas_estado_type.sql` — Alinha retorno de colunas textuais (`estado::TEXT`) em `admin_noc_listar_arenas` para compatibilidade estrita com bancos onde `arenas.estado` é `TEXT`.
19. `019_platform_branding_settings.sql` — Tabela `platform_settings` com RLS restrita para configuração global da logo Fox Replay nos vídeos (preview e download) gerenciada pelo NOC `/admin`.
20. `020_fix_sha256_native_rpcs.sql` — Substitui `digest(..., 'sha256')` por `sha256(convert_to(..., 'UTF8'))` nativo do PostgreSQL em `vincular_totem_por_codigo` e `validar_totem` (evita erro `42883` com `SET search_path = public`).
21. `021_noc_remote_ops_telemetry.sql` — Colunas `telemetria` e `fast_poll_until` em `dispositivos` + `payload` e `result_meta` em `totem_commands` + índice parcial para comandos ativos no Console Remoto NOC v3.1.
22. `022_arena_logo_video_url.sql` — Coluna `logo_video_url` em `arenas` e exposição na view `public_arenas` para diferenciar logo oficial da arena (`logo_url`) da logo sem fundo sobreposta nos vídeos (`logo_video_url`).

### Ambiente existente em produção
- Execute **apenas** as migrações incrementais ainda não aplicadas (ex.: `010`..`022`). Todas as migrações são idempotentes.

### Scripts administrativos manuais (`../scripts/`)
- `supabase/scripts/criar_admin.sql` — Criação ou promoção manual de usuário Super Admin (substitua os placeholders antes de rodar).
- `supabase/scripts/alterar_senha_admin.sql` — Redefinição manual de senha no `auth.users`.

---

## Lifecycle Rules Recomendadas no Cloudflare R2 (AUD-04)

Para evitar acúmulo de uploads incompletos ou arquivos órfãos que nunca foram registrados em `public.replays`:

1. **Regra 1 (segura para ativar imediatamente): Abort Incomplete Multipart Uploads**
   - No Dashboard da Cloudflare: **R2** → Bucket (`R2_BUCKET_NAME`) → **Settings** → **Object lifecycle rules** → **Add rule**.
   - **Rule name:** `abort-incomplete-multipart-1d`
   - **Scope / Prefix:** All objects (ou `raw/`)
   - **Action:** *Abort incomplete multipart uploads* after **1 day**.

2. **Regra 2 (expiração de órfãos em `raw/`): Delete Uploaded Objects**
   - **Rule name:** `expire-raw-orphans`
   - **Prefix:** `raw/`
   - **Action:** *Delete uploaded objects* after **7 days** (ou janela escolhida acima da retenção de 5 dias).
   - > **ATENÇÃO IMPORTANTE (Lances Favoritados):** Na arquitetura atual `both_on_demand` (`006_both_on_demand.sql`), lances favoritados por atletas (`public.favoritos`) são preservados além de 5 dias no banco de dados, mas seu `raw_key` continua apontando para o prefixo `raw/{quadra_id}/...mp4`. Se você ativar a regra de deleção automática em `raw/`, **vídeos brutos de lances favoritados com mais de 7 dias também serão removidos do R2** (a menos que sejam copiados para um prefixo dedicado, como `favorites/`, em uma evolução futura). Avalie esse impacto antes de ativar a Regra 2 em produção.
