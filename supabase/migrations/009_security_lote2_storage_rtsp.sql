-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 009: HARDENING LOTE 2 (AUD-04, AUD-05, AUD-12)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com 002..008 aplicadas.
-- ==============================================================================

-- 1. AUD-04: CONFIGURAR LIMITE DE TAMANHO E MIME TYPES NO BUCKET `replays`
-- Preserva o atributo `public` atual do bucket sem sobrescrevê-lo.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'replays',
    'replays',
    true,
    104857600, -- 100 MB
    ARRAY['video/mp4', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. AUD-05: ÍNDICE PARA EXPURGO PERIÓDICO DE `totem_logs`
CREATE INDEX IF NOT EXISTS idx_totem_logs_criado_em
    ON public.totem_logs(criado_em);

-- 3. AUD-12: VALIDAÇÃO ESTRITA DE `p_camera_url` NA RPC `vincular_totem_por_codigo`
-- Replica a regra de `validarUrlRtsp` usada em PATCH /api/admin/dispositivos.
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

    INSERT INTO public.dispositivos (quadra_id, token_autenticacao, camera_url)
    VALUES (p_quadra_id, v_token, v_camera_limpa);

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
