-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 001: SCHEMA INICIAL LIMPO (SEM POLÍTICAS PERMISSIVAS)
-- Use apenas ao provisionar um projeto Supabase do zero, antes de 002..009.
-- Idempotente: seguro para reexecução.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. TABELAS BASE
CREATE TABLE IF NOT EXISTS public.arenas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    cidade TEXT,
    estado VARCHAR(2),
    foto_url TEXT,
    logo_url TEXT,
    patrocinadores JSONB DEFAULT '[]'::jsonb,
    limite_quadras INTEGER DEFAULT 2,
    plano_nome TEXT DEFAULT 'Plano Básico',
    criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.quadras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    arena_id UUID REFERENCES public.arenas(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    foto_url TEXT,
    status TEXT DEFAULT 'ativa',
    criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.dispositivos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quadra_id UUID REFERENCES public.quadras(id) ON DELETE CASCADE,
    token_autenticacao TEXT NOT NULL UNIQUE,
    camera_url TEXT,
    criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.replays (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quadra_id UUID REFERENCES public.quadras(id) ON DELETE CASCADE,
    video_url TEXT NOT NULL,
    visualizacoes INTEGER DEFAULT 0,
    downloads INTEGER DEFAULT 0,
    criado_em TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pareamentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(10) NOT NULL UNIQUE,
    status VARCHAR(20) DEFAULT 'pendente',
    token_gerado TEXT,
    quadra_id UUID REFERENCES public.quadras(id) ON DELETE CASCADE,
    camera_url TEXT,
    criado_em TIMESTAMPTZ DEFAULT NOW(),
    expira_em TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '1 hour')
);

-- 2. ÍNDICES BASE
CREATE INDEX IF NOT EXISTS idx_arenas_usuario ON public.arenas(usuario_id);
CREATE INDEX IF NOT EXISTS idx_arenas_slug ON public.arenas(slug);
CREATE INDEX IF NOT EXISTS idx_quadras_arena ON public.quadras(arena_id);
CREATE INDEX IF NOT EXISTS idx_dispositivos_quadra ON public.dispositivos(quadra_id);
CREATE INDEX IF NOT EXISTS idx_dispositivos_token ON public.dispositivos(token_autenticacao);
CREATE INDEX IF NOT EXISTS idx_replays_quadra_data ON public.replays(quadra_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_pareamentos_codigo ON public.pareamentos(codigo);

-- 3. HABILITAR RLS (POLÍTICAS E RPCs SÃO APLICADAS A PARTIR DA 002)
ALTER TABLE public.arenas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quadras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispositivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.replays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pareamentos ENABLE ROW LEVEL SECURITY;
