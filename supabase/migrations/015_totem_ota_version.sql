-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO V15: VERSIONAMENTO OTA DA FROTA DE TOTENS
-- Escopo: Adiciona colunas opcionais `daemon_version` e `daemon_sha256` em
--         `public.dispositivos` para rastrear a versão em execução em cada
--         Raspberry Pi e viabilizar atualizações OTA em lote pelo NOC (/admin).
-- Idempotente: pode ser executada com segurança sobre o banco com V14 aplicada.
-- ==============================================================================

ALTER TABLE public.dispositivos
  ADD COLUMN IF NOT EXISTS daemon_version VARCHAR(32);

ALTER TABLE public.dispositivos
  ADD COLUMN IF NOT EXISTS daemon_sha256 VARCHAR(64);
