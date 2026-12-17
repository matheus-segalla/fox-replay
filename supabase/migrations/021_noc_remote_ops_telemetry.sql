-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 021: TELEMETRIA DE HARDWARE, FAST-POLL E PAYLOAD DE COMANDOS NOC
-- Escopo:
--   1. Adiciona `telemetria` (JSONB) e `fast_poll_until` (TIMESTAMPTZ) em `public.dispositivos`
--      para monitorar saúde elétrica, temperatura, link Ethernet, disco e ativar terminal rápido (~2.5s).
--   2. Adiciona `payload` (JSONB) e `result_meta` (JSONB) em `public.totem_commands` para
--      comandos parametrizados seguros (logs filtrados, ping LAN, snapshot, auto-fix, replay teste).
--   3. Nenhuma coluna operacional nova é exposta em views públicas `anon` (AUD-07).
-- Idempotente: segura para reexecução sobre bancos com 001..020 aplicadas.
-- ==============================================================================

ALTER TABLE public.dispositivos
    ADD COLUMN IF NOT EXISTS telemetria JSONB;

ALTER TABLE public.dispositivos
    ADD COLUMN IF NOT EXISTS fast_poll_until TIMESTAMPTZ;

ALTER TABLE public.totem_commands
    ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.totem_commands
    ADD COLUMN IF NOT EXISTS result_meta JSONB;

CREATE INDEX IF NOT EXISTS idx_totem_commands_disp_status_created
    ON public.totem_commands(dispositivo_id, status, created_at ASC)
    WHERE status IN ('pending', 'running');
