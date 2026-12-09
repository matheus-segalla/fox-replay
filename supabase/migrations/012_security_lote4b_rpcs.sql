-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 012: RPC ADMIN DE BUSCA POR E-MAIL E HARDENING DE MÉTRICAS
-- Achados: AUD-22, AUD-23 (SECURITY_AUDIT.md — Lote 4B)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com 001..011 aplicadas.
-- ==============================================================================

-- 1. AUD-22: BUSCA DIRETA INDEXADA DE USUÁRIO POR E-MAIL (SEM LIMITE DE 4.000 CONTAS)
CREATE OR REPLACE FUNCTION public.admin_buscar_usuario_por_email(p_email TEXT)
RETURNS TABLE (
    id UUID,
    email TEXT,
    raw_user_meta_data JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT;
BEGIN
    v_email := LOWER(TRIM(COALESCE(p_email, '')));
    IF v_email = '' THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT u.id, u.email::TEXT, u.raw_user_meta_data
    FROM auth.users u
    WHERE LOWER(u.email) = v_email
    LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_buscar_usuario_por_email(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_buscar_usuario_por_email(TEXT) TO service_role;

-- 2. AUD-23: REVOGAR EXECUÇÃO PÚBLICA DAS RPCs DE VISUALIZAÇÕES E DOWNLOADS
-- Os incrementos passam a ocorrer exclusivamente via endpoints server-side com rate limit.
REVOKE ALL ON FUNCTION public.incrementar_visualizacao(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.incrementar_visualizacao(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.incrementar_download(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.incrementar_download(UUID) TO service_role;
