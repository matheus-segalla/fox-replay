# ⚠️ AVISO CRÍTICO — SCRIPTS LEGADOS ARQUIVADOS (NÃO EXECUTAR)

**NÃO execute nenhum arquivo desta pasta em produção ou em novos ambientes.**

Estes scripts foram arquivados para impedir execução acidental (achado **AUD-13** de `SECURITY_AUDIT.md`). Todos os recursos válidos já foram consolidados e corrigidos em [`supabase/migrations/`](../supabase/migrations/).

## Riscos conhecidos nos scripts arquivados

| Arquivo | Risco se executado hoje |
| :--- | :--- |
| `supabase_completo.sql` | Define políticas permissivas para `anon` (incluindo `INSERT` irrestrito no bucket `replays` e `FOR ALL USING (true)` em `pareamentos`). |
| `supabase_security_hardening.sql` | Reintroduz `expurgar_replays_antigos()` sem `SET search_path`/`REVOKE` e com assinatura incompatível com a V6, além de políticas permissivas em `pareamentos`. |
| `atualizar_retencao_5_dias.sql` | Sobrescreve `expurgar_replays_antigos()` com assinatura antiga sem `raw_key` e `export_keys`, quebrando `/api/cron/expurgo`. |
| `corrigir_vincular_totem.sql` | Sobrescreve `vincular_totem_por_codigo` removendo a validação estrita de URL RTSP adicionada na migração `009` (AUD-12). |
| `adicionar_limite_quadras_arenas.sql`, `adicionar_metricas_replays.sql`, `adicionar_patrocinadores_arenas.sql`, `supabase_favoritos_atleta.sql`, `corrigir_seguranca_storage_svg.sql` | Patches antigos já absorvidos e superados pelas migrações `002` a `009`. |
