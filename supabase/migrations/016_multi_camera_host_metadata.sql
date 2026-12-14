-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V16: METADADOS DE HOST MULTI-CÂMERA EM DISPOSITIVOS
-- Idempotente: segura para reexecução sobre bancos com V15 aplicada.
-- ==============================================================================

ALTER TABLE public.dispositivos
    ADD COLUMN IF NOT EXISTS host_id VARCHAR(64);

ALTER TABLE public.dispositivos
    ADD COLUMN IF NOT EXISTS canal_indice SMALLINT;

ALTER TABLE public.dispositivos
    ADD COLUMN IF NOT EXISTS gpio_pin SMALLINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_dispositivos_canal_indice'
          AND conrelid = 'public.dispositivos'::regclass
    ) THEN
        ALTER TABLE public.dispositivos
            ADD CONSTRAINT chk_dispositivos_canal_indice
            CHECK (canal_indice IS NULL OR (canal_indice >= 1 AND canal_indice <= 8));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_dispositivos_gpio_pin'
          AND conrelid = 'public.dispositivos'::regclass
    ) THEN
        ALTER TABLE public.dispositivos
            ADD CONSTRAINT chk_dispositivos_gpio_pin
            CHECK (gpio_pin IS NULL OR (gpio_pin >= 2 AND gpio_pin <= 27));
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_dispositivos_host_id
    ON public.dispositivos(host_id)
    WHERE host_id IS NOT NULL;
