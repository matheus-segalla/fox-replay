-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V5: PIPELINE ASSÍNCRONO DE VÍDEO (RAW -> WORKER -> FINAL)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre o banco com V4 aplicada.
-- ==============================================================================

-- 1. NOVAS COLUNAS NA TABELA `replays` (COMPATÍVEL COM HISTÓRICO EXISTENTE)
-- Vídeos antigos permanecem com status = 'ready' para manter compatibilidade total.
ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ready';

ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS raw_video_url TEXT;

ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS branding_snapshot JSONB;

ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS video_metadata JSONB;

ALTER TABLE public.replays
    ADD COLUMN IF NOT EXISTS erro_processamento TEXT;

CREATE INDEX IF NOT EXISTS idx_replays_status
    ON public.replays(status);

-- 2. TABELA DE FILA PERSISTENTE `video_jobs`
CREATE TABLE IF NOT EXISTS public.video_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    replay_id UUID NOT NULL UNIQUE REFERENCES replays(id) ON DELETE CASCADE,
    arena_id UUID REFERENCES arenas(id) ON DELETE CASCADE,
    quadra_id UUID NOT NULL REFERENCES quadras(id) ON DELETE CASCADE,
    dispositivo_id UUID REFERENCES dispositivos(id) ON DELETE SET NULL,
    raw_path TEXT NOT NULL,
    final_path TEXT NOT NULL,
    branding_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'pending', -- pending | processing | completed | failed
    tentativas INTEGER NOT NULL DEFAULT 0,
    max_tentativas INTEGER NOT NULL DEFAULT 5,
    proxima_tentativa_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_by TEXT,
    locked_at TIMESTAMPTZ,
    ultimo_erro TEXT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    concluido_em TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_video_jobs_pending
    ON public.video_jobs(status, proxima_tentativa_em)
    WHERE status IN ('pending', 'processing');

-- 3. RLS NA TABELA `video_jobs` (SOMENTE BACKEND/WORKER VIA SERVICE_ROLE OU SUPER ADMIN)
ALTER TABLE public.video_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Somente Super Admin gerencia video_jobs" ON public.video_jobs;
CREATE POLICY "Somente Super Admin gerencia video_jobs"
ON public.video_jobs FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());

-- 4. FUNÇÃO RPC PARA CLAIM ATÔMICO COM `FOR UPDATE SKIP LOCKED`
-- Garante que múltiplos workers nunca peguem o mesmo job e recupera jobs órfãos
-- cujo worker caiu ou excedeu o timeout.
CREATE OR REPLACE FUNCTION public.claim_next_video_job(
    p_worker_id TEXT,
    p_lock_timeout_seconds INTEGER DEFAULT 300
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
        AND locked_at IS NOT NULL
        AND locked_at < NOW() - make_interval(secs => GREATEST(60, p_lock_timeout_seconds))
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
        locked_at = NOW(),
        tentativas = tentativas + 1
    WHERE id = v_job.id
    RETURNING * INTO v_job;

    RETURN NEXT v_job;
END;
$$;
