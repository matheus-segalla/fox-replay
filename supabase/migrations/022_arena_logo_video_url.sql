-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 022: LOGO SEPARADA PARA VÍDEO (SEM FUNDO) NA ARENA
-- Escopo: Diferencia `arenas.logo_url` (logo oficial exibida no portal/cabeçalhos)
--         de `arenas.logo_video_url` (PNG transparente sobreposto nos vídeos 9:16).
-- Idempotente: pode ser executada com segurança sobre bancos com 001..021 aplicadas.
-- ==============================================================================

-- 1. Nova coluna opcional na tabela base `public.arenas`
ALTER TABLE public.arenas
  ADD COLUMN IF NOT EXISTS logo_video_url TEXT;

COMMENT ON COLUMN public.arenas.logo_url IS
  'URL da logomarca oficial da arena (exibida no portal da arena e cabeçalhos).';

COMMENT ON COLUMN public.arenas.logo_video_url IS
  'URL da logomarca da arena sem fundo (PNG transparente) sobreposta no topo direito dos vídeos.';

-- 2. Atualizar view pública `public.public_arenas` mantendo ordem das colunas existentes
--    (PostgreSQL exige anexar novas colunas ao final em CREATE OR REPLACE VIEW)
CREATE OR REPLACE VIEW public.public_arenas AS
SELECT
    id,
    nome,
    slug,
    cidade,
    estado,
    foto_url,
    logo_url,
    patrocinadores,
    criado_em,
    logo_video_url
FROM public.arenas
WHERE ativa = true;

REVOKE ALL ON public.public_arenas FROM PUBLIC;
GRANT SELECT ON public.public_arenas TO anon, authenticated, service_role;
