-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 020: HASH SHA-256 NATIVO NAS RPCs DE TOTEM
-- Escopo:
--   Substitui `digest(..., 'sha256')` (extensão pgcrypto em schema `extensions`)
--   pela função nativa do PostgreSQL `sha256(convert_to(..., 'UTF8'))` nas RPCs
--   `vincular_totem_por_codigo` e `validar_totem`, eliminando o erro 42883
--   (`function digest(text, unknown) does not exist`) com `SET search_path = public`.
-- Idempotente: segura para reexecução sobre bancos com 001..019 aplicadas.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.vincular_totem_por_codigo(
    p_codigo TEXT,
    p_quadra_id UUID,
    p_camera_url TEXT DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    v_token_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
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

CREATE OR REPLACE FUNCTION public.validar_totem(p_token text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_quadra_id uuid;
    v_hash text;
BEGIN
    IF p_token IS NULL OR LENGTH(TRIM(p_token)) < 16 THEN
        RETURN json_build_object('valido', false, 'quadra_id', null);
    END IF;

    v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');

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

NOTIFY pgrst, 'reload schema';
