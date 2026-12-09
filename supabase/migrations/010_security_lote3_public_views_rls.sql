-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 010: VIEWS PÚBLICAS SEGURAS, RLS RESTRITA E BUCKET PRIVADO
-- Achados: AUD-07 (SECURITY_AUDIT.md — Lote 3)
-- Execute este script no SQL Editor do seu Dashboard Supabase.
-- Idempotente: pode ser executado com segurança sobre bancos com 001..009 aplicadas.
-- ==============================================================================

-- 1. VIEWS PÚBLICAS SEGURAS (APENAS ARENAS ATIVAS E COLUNAS PÚBLICAS)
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
    criado_em
FROM public.arenas
WHERE ativa = true;

CREATE OR REPLACE VIEW public.public_replays AS
SELECT
    r.id,
    r.quadra_id,
    q.nome AS quadra_nome,
    a.id AS arena_id,
    a.nome AS arena_nome,
    a.cidade AS arena_cidade,
    r.thumbnail_url,
    r.status,
    r.visualizacoes,
    r.downloads,
    r.criado_em
FROM public.replays r
JOIN public.quadras q ON q.id = r.quadra_id
JOIN public.arenas a ON a.id = q.arena_id
WHERE a.ativa = true;

REVOKE ALL ON public.public_arenas, public.public_replays FROM PUBLIC;
GRANT SELECT ON public.public_arenas, public.public_replays TO anon, authenticated, service_role;

-- 2. RESTRINGIR LEITURA DIRETA DE `anon` NAS TABELAS BASE `arenas` E `replays`
DROP POLICY IF EXISTS "Leitura pública de arenas" ON public.arenas;
DROP POLICY IF EXISTS "Dono ou Super Admin pode ler arenas" ON public.arenas;
REVOKE SELECT ON public.arenas FROM anon;

CREATE POLICY "Dono ou Super Admin pode ler arenas"
ON public.arenas FOR SELECT
TO authenticated
USING (auth.uid() = usuario_id OR public.is_super_admin());

DROP POLICY IF EXISTS "Leitura pública de replays" ON public.replays;
DROP POLICY IF EXISTS "Dono ou Super Admin pode ler replays" ON public.replays;
REVOKE SELECT ON public.replays FROM anon;

CREATE POLICY "Dono ou Super Admin pode ler replays"
ON public.replays FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR quadra_id IN (
        SELECT q.id
        FROM public.quadras q
        JOIN public.arenas a ON q.arena_id = a.id
        WHERE a.usuario_id = auth.uid()
    )
);

-- 3. RESTRINGIR `quadras` PÚBLICAS APENAS A ARENAS ATIVAS (OU DONO / SUPER ADMIN)
DROP POLICY IF EXISTS "Leitura pública de quadras" ON public.quadras;
DROP POLICY IF EXISTS "Dono ou Super Admin pode ler quadras" ON public.quadras;

CREATE POLICY "Leitura pública de quadras"
ON public.quadras FOR SELECT
TO anon, authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.public_arenas pa
        WHERE pa.id = quadras.arena_id
    )
);

CREATE POLICY "Dono ou Super Admin pode ler quadras"
ON public.quadras FOR SELECT
TO authenticated
USING (
    public.is_super_admin()
    OR arena_id IN (
        SELECT id FROM public.arenas WHERE usuario_id = auth.uid()
    )
);

-- 4. TORNAR BUCKET `replays` PRIVADO (ACESSO VIA URL ASSINADA NO SERVIDOR)
UPDATE storage.buckets
SET public = false
WHERE id = 'replays';

DROP POLICY IF EXISTS "Acesso público de leitura aos vídeos" ON storage.objects;
