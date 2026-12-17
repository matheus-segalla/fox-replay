-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 019: CONFIGURAÇÕES GLOBAIS DE MARCA (LOGO DOS VÍDEOS)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com 001..018 aplicadas.
-- ==============================================================================

-- 1. TABELA DE CONFIGURAÇÕES GLOBAIS DA PLATAFORMA
CREATE TABLE IF NOT EXISTS public.platform_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.platform_settings IS
    'Configurações globais da plataforma Fox Replay gerenciadas pelo NOC Super Admin.';

-- 2. RLS RESTRITA (AUD-07)
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_settings_public_branding_read" ON public.platform_settings;
CREATE POLICY "platform_settings_public_branding_read"
    ON public.platform_settings
    FOR SELECT
    TO anon, authenticated
    USING (key = 'branding');

DROP POLICY IF EXISTS "platform_settings_super_admin_insert" ON public.platform_settings;
CREATE POLICY "platform_settings_super_admin_insert"
    ON public.platform_settings
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "platform_settings_super_admin_update" ON public.platform_settings;
CREATE POLICY "platform_settings_super_admin_update"
    ON public.platform_settings
    FOR UPDATE
    TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "platform_settings_super_admin_delete" ON public.platform_settings;
CREATE POLICY "platform_settings_super_admin_delete"
    ON public.platform_settings
    FOR DELETE
    TO authenticated
    USING (public.is_super_admin());

-- 3. SEED IDEMPOTENTE DA CHAVE DE BRANDING (NULL = USA LOGO PADRÃO DO SITE)
INSERT INTO public.platform_settings (key, value)
VALUES (
    'branding',
    jsonb_build_object(
        'video_logo_url', NULL,
        'video_logo_path', NULL
    )
)
ON CONFLICT (key) DO NOTHING;

-- 4. REFORÇO DE LIMITES DO BUCKET `midia-arenas` SEM ALTERAR ATRIBUTO `public`
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'midia-arenas',
    'midia-arenas',
    true,
    5242880, -- 5 MB
    ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
