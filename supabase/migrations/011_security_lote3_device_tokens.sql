-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 011: HASH SHA-256 DE TOKENS DE DISPOSITIVOS
-- Achado: AUD-10 (SECURITY_AUDIT.md — Lote 3)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com 001..010 aplicadas.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. NOVAS COLUNAS DE HASH E SUFIXO EM `dispositivos`
ALTER TABLE public.dispositivos ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE public.dispositivos ADD COLUMN IF NOT EXISTS token_sufixo VARCHAR(16);
ALTER TABLE public.dispositivos ADD COLUMN IF NOT EXISTS token_rotacionado_em TIMESTAMPTZ;
ALTER TABLE public.dispositivos ALTER COLUMN token_autenticacao DROP NOT NULL;

-- 2. BACKFILL SEGURO DE TOKENS EXISTENTES EM TEXTO CLARO PARA SHA-256
UPDATE public.dispositivos
SET token_hash = encode(digest(token_autenticacao, 'sha256'), 'hex'),
    token_sufixo = RIGHT(token_autenticacao, 8),
    token_autenticacao = NULL
WHERE token_autenticacao IS NOT NULL
  AND token_hash IS NULL;

UPDATE public.dispositivos
SET token_autenticacao = NULL
WHERE token_hash IS NOT NULL
  AND token_autenticacao IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_dispositivos_token_hash
    ON public.dispositivos(token_hash)
    WHERE token_hash IS NOT NULL;

-- 3. ATUALIZAR RPC `vincular_totem_por_codigo` PARA GRAVAR APENAS `token_hash` + `token_sufixo`
CREATE OR REPLACE FUNCTION public.vincular_totem_por_codigo(
    p_codigo TEXT,
    p_quadra_id UUID,
    p_camera_url TEXT DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_codigo_norm TEXT;
    v_pareamento_id UUID;
    v_token TEXT;
    v_token_hash TEXT;
    v_token_sufixo VARCHAR(16);
    v_camera_limpa TEXT;
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Apenas técnicos/administradores Fox Replay podem vincular totens.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.quadras WHERE id = p_quadra_id) THEN
        RAISE EXCEPTION 'Quadra não encontrada.';
    END IF;

    v_camera_limpa := NULLIF(TRIM(COALESCE(p_camera_url, '')), '');
    IF v_camera_limpa IS NOT NULL THEN
        IF CHAR_LENGTH(v_camera_limpa) > 512
           OR v_camera_limpa !~* '^rtsps?://.+'
           OR v_camera_limpa ~ '[[:space:][:cntrl:]"'']'
        THEN
            RAISE EXCEPTION 'URL RTSP inválida. Deve iniciar com rtsp:// ou rtsps://, ter no máximo 512 caracteres e não conter espaços, aspas ou caracteres de controle.';
        END IF;
    END IF;

    v_codigo_norm := UPPER(TRIM(COALESCE(p_codigo, '')));
    IF LENGTH(v_codigo_norm) = 6 AND POSITION('-' IN v_codigo_norm) = 0 THEN
        v_codigo_norm := SUBSTRING(v_codigo_norm FROM 1 FOR 3) || '-' || SUBSTRING(v_codigo_norm FROM 4 FOR 3);
    END IF;

    SELECT id
    INTO v_pareamento_id
    FROM public.pareamentos
    WHERE codigo = v_codigo_norm
      AND status = 'pendente'
      AND (expira_em IS NULL OR expira_em > NOW())
    FOR UPDATE;

    IF v_pareamento_id IS NULL THEN
        RAISE EXCEPTION 'Código do Totem não encontrado, expirado ou já vinculado. Verifique a TV da quadra.';
    END IF;

    v_token := 'fox_tok_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    v_token_hash := encode(digest(v_token, 'sha256'), 'hex');
    v_token_sufixo := RIGHT(v_token, 8);

    INSERT INTO public.dispositivos (quadra_id, token_autenticacao, token_hash, token_sufixo, camera_url)
    VALUES (p_quadra_id, NULL, v_token_hash, v_token_sufixo, v_camera_limpa);

    UPDATE public.pareamentos
    SET status = 'vinculado',
        token_gerado = v_token,
        quadra_id = p_quadra_id,
        camera_url = v_camera_limpa
    WHERE id = v_pareamento_id;

    RETURN json_build_object('ok', true, 'quadra_id', p_quadra_id);
END;
$$;

REVOKE ALL ON FUNCTION public.vincular_totem_por_codigo(TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vincular_totem_por_codigo(TEXT, UUID, TEXT) TO authenticated;

-- 4. ATUALIZAR RPC `validar_totem` PARA VALIDAR VIA `token_hash` (COM FALLBACK TRANSITÓRIO)
CREATE OR REPLACE FUNCTION public.validar_totem(p_token text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_quadra_id uuid;
    v_hash text;
BEGIN
    IF p_token IS NULL OR LENGTH(TRIM(p_token)) < 16 THEN
        RETURN json_build_object('valido', false, 'quadra_id', null);
    END IF;

    v_hash := encode(digest(p_token, 'sha256'), 'hex');

    SELECT quadra_id INTO v_quadra_id
    FROM public.dispositivos
    WHERE token_hash = v_hash
       OR token_autenticacao = p_token
    LIMIT 1;

    IF v_quadra_id IS NOT NULL THEN
        RETURN json_build_object('valido', true, 'quadra_id', v_quadra_id);
    ELSE
        RETURN json_build_object('valido', false, 'quadra_id', null);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.validar_totem(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validar_totem(text) TO service_role;
