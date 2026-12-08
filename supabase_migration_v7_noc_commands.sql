-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V7: CONSOLE REMOTO DE COMANDOS SEGUROS NO NOC (/admin)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre o banco com V6 aplicada.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.totem_commands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispositivo_id UUID NOT NULL REFERENCES public.dispositivos(id) ON DELETE CASCADE,
    action VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | running | completed | failed
    output TEXT,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    executed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_totem_commands_disp_created
    ON public.totem_commands(dispositivo_id, created_at DESC);

ALTER TABLE public.totem_commands ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Somente Super Admin gerencia totem_commands" ON public.totem_commands;
CREATE POLICY "Somente Super Admin gerencia totem_commands"
ON public.totem_commands FOR ALL
TO authenticated
USING (public.is_super_admin())
WITH CHECK (public.is_super_admin());
