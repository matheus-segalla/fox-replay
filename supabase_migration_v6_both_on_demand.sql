-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V6: ARQUITETURA BOTH_ON_DEMAND
-- Execute este script inteiro no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre o banco com V5 aplicada.
-- ==============================================================================

-- 1. IDENTIDADE VISUAL VERSIONADA POR ARENA
CREATE TABLE IF NOT EXISTS public.arena_branding_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    arena_id UUID NOT NULL REFERENCES public.arenas(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    config_hash TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    overlay_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (arena_id, version),
    UNIQUE (arena_id, config_hash)
);

CREATE INDEX IF NOT EXISTS idx_arena_branding_versions_arena
    ON public.arena_branding_versions(arena_id, version DESC);

ALTER TABLE public.arena_branding_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública de versões de branding" ON public.arena_branding_versions;
CREATE POLICY "Leitura pública de versões de branding"
ON public.arena_branding_versions FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Gestor ou Super Admin gerencia versões de branding" ON public.arena_branding_versions;
CREATE POLICY "Gestor ou Super Admin gerencia versões de branding"
ON public.arena_branding_versions FOR ALL
TO authenticated
USING (
    public.is_super_admin()
    OR EXISTS (
        SELECT 1 FROM public.arenas a
        WHERE a.id = arena_branding_versions.arena_id
          AND a.usuario_id = auth.uid()
    )
)
WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
        SELECT 1 FROM public.arenas a
        WHERE a.id = arena_branding_versions.arena_id
          AND a.usuario_id = auth.uid()
    )
);

-- 2. NOVAS COLUNAS EM `replays` (PRESERVA HISTÓRICO EXISTENTE)
ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS raw_key TEXT;

ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS branding_version_id UUID REFERENCES public.arena_branding_versions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_replays_branding_version
    ON public.replays(branding_version_id);

-- 3. TABELA DE EXPORTAÇÕES SOB DEMANDA (`replay_exports`)
CREATE TABLE IF NOT EXISTS public.replay_exports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    replay_id UUID NOT NULL REFERENCES public.replays(id) ON DELETE CASCADE,
    branding_version_id UUID REFERENCES public.arena_branding_versions(id) ON DELETE SET NULL,
    export_profile TEXT NOT NULL DEFAULT 'reels_1080x1920',
    status TEXT NOT NULL DEFAULT 'pending', -- pending | processing | ready | failed
    output_key TEXT,
    file_size_bytes BIGINT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotência estrita mesmo quando branding_version_id for NULL (replays legados)
CREATE UNIQUE INDEX IF NOT EXISTS uq_replay_exports_idempotency
    ON public.replay_exports (
        replay_id,
        COALESCE(branding_version_id, '00000000-0000-0000-0000-000000000000'::uuid),
        export_profile
    );

CREATE INDEX IF NOT EXISTS idx_replay_exports_status
    ON public.replay_exports(status, updated_at DESC);

ALTER TABLE public.replay_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leitura pública de exports" ON public.replay_exports;
CREATE POLICY "Leitura pública de exports"
ON public.replay_exports FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Somente Super Admin escreve replay_exports" ON public.replay_exports;
CREATE POLICY "Somente Super Admin escreve replay_exports"
ON public.replay_exports FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- 4. ADAPTAÇÃO DA TABELA `video_jobs` EXISTENTE PARA EXPORTAÇÕES SOB DEMANDA
ALTER TABLE public.video_jobs
    DROP CONSTRAINT IF EXISTS video_jobs_replay_id_key;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS export_id UUID UNIQUE REFERENCES public.replay_exports(id) ON DELETE CASCADE;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS worker_id TEXT;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS output_key TEXT;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS error_message TEXT;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 5. RPC ATÔMICA DE CLAIM COM `FOR UPDATE SKIP LOCKED` + RECUPERAÇÃO POR HEARTBEAT
CREATE OR REPLACE FUNCTION public.claim_next_video_job(
    p_worker_id TEXT,
    p_lock_timeout_seconds INTEGER DEFAULT 180
)
RETURNS SETOF public.video_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_job public.video_jobs%ROWTYPE;
BEGIN
    SELECT *
    INTO v_job
    FROM public.video_jobs
    WHERE (
        status = 'pending'
        AND proxima_tentativa_em <= NOW()
    ) OR (
        status = 'processing'
        AND COALESCE(heartbeat_at, locked_at) IS NOT NULL
        AND COALESCE(heartbeat_at, locked_at) < NOW() - make_interval(secs => GREATEST(60, p_lock_timeout_seconds))
    )
    ORDER BY criado_em ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    UPDATE public.video_jobs
    SET
        status = 'processing',
        locked_by = p_worker_id,
        worker_id = p_worker_id,
        locked_at = NOW(),
        heartbeat_at = NOW(),
        updated_at = NOW(),
        tentativas = GREATEST(tentativas, attempts) + 1,
        attempts = GREATEST(tentativas, attempts) + 1
    WHERE id = v_job.id
    RETURNING * INTO v_job;

    RETURN NEXT v_job;
END;
$$;

-- 6. RPC DE HEARTBEAT PARA O WORKER DA VPS RENOVAR O LOCK ENQUANTO PROCESSA
CREATE OR REPLACE FUNCTION public.heartbeat_video_job(
    p_job_id UUID,
    p_worker_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    UPDATE public.video_jobs
    SET
        heartbeat_at = NOW(),
        updated_at = NOW()
    WHERE id = p_job_id
      AND status = 'processing'
      AND (worker_id = p_worker_id OR locked_by = p_worker_id);

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.heartbeat_video_job(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.heartbeat_video_job(UUID, TEXT) TO service_role;

-- 7. ATUALIZAÇÃO DA RPC `expurgar_replays_antigos()` PARA RETORNAR RAW_KEY E EXPORT_KEYS
DROP FUNCTION IF EXISTS public.expurgar_replays_antigos();
CREATE OR REPLACE FUNCTION public.expurgar_replays_antigos()
RETURNS TABLE (
    id UUID,
    video_url TEXT,
    raw_video_url TEXT,
    raw_key TEXT,
    thumbnail_url TEXT,
    export_keys TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    WITH candidatos AS (
        SELECT
            r.id,
            r.video_url,
            r.raw_video_url,
            r.raw_key,
            r.thumbnail_url,
            COALESCE(
                ARRAY(
                    SELECT re.output_key
                    FROM public.replay_exports re
                    WHERE re.replay_id = r.id
                      AND re.output_key IS NOT NULL
                ),
                ARRAY[]::TEXT[]
            ) AS export_keys
        FROM public.replays r
        WHERE r.criado_em < (NOW() - INTERVAL '5 days')
          AND NOT EXISTS (
              SELECT 1 FROM public.favoritos f WHERE f.replay_id = r.id
          )
    ),
    deletados AS (
        DELETE FROM public.replays r
        USING candidatos c
        WHERE r.id = c.id
        RETURNING c.id, c.video_url, c.raw_video_url, c.raw_key, c.thumbnail_url, c.export_keys
    )
    SELECT d.id, d.video_url, d.raw_video_url, d.raw_key, d.thumbnail_url, d.export_keys
    FROM deletados d;
END;
$$;

REVOKE ALL ON FUNCTION public.expurgar_replays_antigos() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expurgar_replays_antigos() TO service_role;
