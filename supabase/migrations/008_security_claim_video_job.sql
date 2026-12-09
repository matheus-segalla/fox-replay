-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V8: HARDENING DE PERMISSÕES DA RPC claim_next_video_job
-- Achado: AUD-01 (SECURITY_AUDIT.md — Lote 1)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com V5/V6/V7 aplicadas.
-- ==============================================================================

REVOKE ALL ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) TO service_role;
