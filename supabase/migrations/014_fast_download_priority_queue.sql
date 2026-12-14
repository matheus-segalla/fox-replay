-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V14: FILA PRIORIZADA PARA DOWNLOAD INSTANTÂNEO
-- Escopo: FAST_DOWNLOAD_PLAN / TASK-01 (AUD-01, AUD-12, AUD-13)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com V13 aplicada.
-- ==============================================================================

-- 1. COLUNAS DE PRIORIDADE E ORIGEM DO DISPARO EM `public.video_jobs`
-- Escala de prioridade: 10 = prerender (background), 100 = manual (clique do atleta)
ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS priority SMALLINT NOT NULL DEFAULT 10;

ALTER TABLE public.video_jobs
    ADD COLUMN IF NOT EXISTS trigger_source TEXT NOT NULL DEFAULT 'manual';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_video_jobs_trigger_source'
          AND conrelid = 'public.video_jobs'::regclass
    ) THEN
        ALTER TABLE public.video_jobs
            ADD CONSTRAINT chk_video_jobs_trigger_source
            CHECK (trigger_source IN ('prerender', 'manual'));
    END IF;
END;
$$;

-- 2. ÍNDICE PARCIAL PARA CLAIM PRIORIZADO DE JOBS PENDENTES/EM PROCESSAMENTO
CREATE INDEX IF NOT EXISTS idx_video_jobs_priority_pending
    ON public.video_jobs (priority DESC, criado_em ASC)
    WHERE status IN ('pending', 'processing');

-- 3. ATUALIZAÇÃO DA RPC `claim_next_video_job` COM ORDENAÇÃO PRIORIZADA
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
    ORDER BY priority DESC, criado_em ASC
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

REVOKE ALL ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_video_job(TEXT, INTEGER) TO service_role;
