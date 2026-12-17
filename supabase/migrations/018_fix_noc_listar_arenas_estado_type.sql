-- ==============================================================================
-- FOX REPLAY — MIGRAÇÃO 018: COMPATIBILIDADE DE TIPO EM `admin_noc_listar_arenas`
-- Escopo: Alinha retorno de `estado` (e demais colunas textuais) para `TEXT` com
--         cast explícito `::TEXT`, evitando erro 42804 quando `arenas.estado` for
--         `TEXT` em produção.
-- Idempotente: segura para reexecução sobre bancos com 017 aplicada.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.admin_noc_listar_arenas(TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.admin_noc_listar_arenas(
    p_search TEXT DEFAULT NULL,
    p_status TEXT DEFAULT 'todas',
    p_sort TEXT DEFAULT 'alertas_primeiro',
    p_page INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 15,
    p_release_version TEXT DEFAULT NULL,
    p_release_sha256 TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    usuario_id UUID,
    nome TEXT,
    slug TEXT,
    cidade TEXT,
    estado TEXT,
    foto_url TEXT,
    logo_url TEXT,
    limite_quadras INTEGER,
    plano_nome TEXT,
    ativa BOOLEAN,
    criado_em TIMESTAMPTZ,
    gestor_email TEXT,
    gestor_nome TEXT,
    gestor_telefone TEXT,
    total_filtered BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_limite_online TIMESTAMPTZ := NOW() - INTERVAL '3 minutes';
    v_page INTEGER := GREATEST(1, COALESCE(p_page, 1));
    v_page_size INTEGER := GREATEST(1, LEAST(100, COALESCE(p_page_size, 15)));
    v_offset INTEGER := (v_page - 1) * v_page_size;
    v_search TEXT := NULLIF(LOWER(TRIM(COALESCE(p_search, ''))), '');
    v_search_like TEXT;
    v_status TEXT := COALESCE(NULLIF(TRIM(p_status), ''), 'todas');
    v_sort TEXT := COALESCE(NULLIF(TRIM(p_sort), ''), 'alertas_primeiro');
BEGIN
    IF v_search IS NOT NULL THEN
        v_search_like := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    END IF;

    RETURN QUERY
    WITH disp_por_quadra AS (
        SELECT DISTINCT ON (d.quadra_id)
            d.quadra_id,
            d.ultimo_heartbeat,
            COALESCE(d.camera_online, true) AS camera_online,
            COALESCE(d.fila_offline_qtd, 0) AS fila_offline_qtd,
            d.daemon_version,
            d.daemon_sha256,
            d.host_id
        FROM public.dispositivos d
        ORDER BY d.quadra_id, d.criado_em ASC
    ),
    quadras_saude AS (
        SELECT
            q.arena_id,
            q.id AS quadra_id,
            dpq.host_id,
            (dpq.quadra_id IS NOT NULL) AS tem_totem,
            (dpq.quadra_id IS NOT NULL AND dpq.ultimo_heartbeat IS NOT NULL AND dpq.ultimo_heartbeat > v_limite_online) AS is_online,
            (dpq.quadra_id IS NOT NULL AND dpq.ultimo_heartbeat IS NOT NULL AND dpq.ultimo_heartbeat > v_limite_online AND dpq.camera_online = false) AS is_camera_off,
            (dpq.quadra_id IS NOT NULL AND (dpq.ultimo_heartbeat IS NULL OR dpq.ultimo_heartbeat <= v_limite_online)) AS is_offline,
            COALESCE(dpq.fila_offline_qtd, 0) AS fila_offline_qtd,
            (
                dpq.quadra_id IS NOT NULL
                AND NULLIF(TRIM(COALESCE(p_release_sha256, '')), '') IS NOT NULL
                AND NOT (
                    dpq.daemon_sha256 = p_release_sha256
                    AND (
                        NULLIF(TRIM(COALESCE(p_release_version, '')), '') IS NULL
                        OR dpq.daemon_version = p_release_version
                    )
                )
            ) AS is_outdated
        FROM public.quadras q
        LEFT JOIN disp_por_quadra dpq ON dpq.quadra_id = q.id
    ),
    arenas_base AS (
        SELECT
            a.id,
            a.usuario_id,
            a.nome::TEXT AS nome,
            a.slug::TEXT AS slug,
            a.cidade::TEXT AS cidade,
            a.estado::TEXT AS estado,
            a.foto_url::TEXT AS foto_url,
            a.logo_url::TEXT AS logo_url,
            a.limite_quadras,
            a.plano_nome::TEXT AS plano_nome,
            COALESCE(a.ativa, true) AS ativa,
            a.criado_em,
            u.email::TEXT AS gestor_email,
            NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'nome_completo', u.raw_user_meta_data->>'name', '')), '') AS gestor_nome,
            NULLIF(TRIM(COALESCE(u.raw_user_meta_data->>'telefone', u.raw_user_meta_data->>'phone', u.phone, '')), '') AS gestor_telefone,
            COUNT(qs.quadra_id) AS total_quadras,
            COUNT(qs.quadra_id) FILTER (WHERE qs.is_online AND NOT qs.is_camera_off) AS totens_online,
            COUNT(qs.quadra_id) FILTER (WHERE qs.is_offline) AS totens_offline,
            COUNT(qs.quadra_id) FILTER (WHERE qs.is_camera_off) AS totens_camera_off,
            COUNT(qs.quadra_id) FILTER (WHERE NOT qs.tem_totem) AS sem_totem,
            COUNT(qs.quadra_id) FILTER (WHERE qs.is_outdated) AS totens_desatualizados,
            COALESCE(SUM(qs.fila_offline_qtd), 0) AS fila_offline_total,
            BOOL_OR(
                v_search_like IS NOT NULL
                AND qs.host_id IS NOT NULL
                AND LOWER(qs.host_id) LIKE v_search_like ESCAPE '\'
            ) AS bate_host
        FROM public.arenas a
        LEFT JOIN auth.users u ON u.id = a.usuario_id
        LEFT JOIN quadras_saude qs ON qs.arena_id = a.id
        GROUP BY
            a.id, a.usuario_id, a.nome, a.slug, a.cidade, a.estado,
            a.foto_url, a.logo_url, a.limite_quadras, a.plano_nome,
            a.ativa, a.criado_em, u.email, u.raw_user_meta_data, u.phone
    ),
    filtradas AS (
        SELECT
            ab.*,
            (ab.ativa = true AND (ab.totens_offline > 0 OR ab.totens_camera_off > 0 OR ab.fila_offline_total > 0)) AS tem_alerta,
            CASE
                WHEN ab.ativa = false THEN 4
                WHEN ab.totens_camera_off > 0 THEN 0
                WHEN ab.totens_offline > 0 THEN 1
                WHEN ab.fila_offline_total > 0 OR ab.totens_desatualizados > 0 THEN 2
                ELSE 3
            END AS prioridade_noc
        FROM arenas_base ab
        WHERE
            (
                v_status = 'todas'
                OR (v_status = 'pausadas' AND ab.ativa = false)
                OR (v_status = 'alertas' AND ab.ativa = true AND (ab.totens_offline > 0 OR ab.totens_camera_off > 0 OR ab.fila_offline_total > 0))
                OR (v_status = 'online' AND ab.ativa = true AND ab.total_quadras > 0 AND ab.totens_online = ab.total_quadras AND ab.totens_offline = 0 AND ab.totens_camera_off = 0 AND ab.fila_offline_total = 0)
                OR (v_status = 'desatualizadas' AND ab.ativa = true AND ab.totens_desatualizados > 0)
                OR (v_status = 'sem_totem' AND ab.ativa = true AND (ab.total_quadras = 0 OR ab.sem_totem > 0))
            )
            AND (
                v_search_like IS NULL
                OR COALESCE(ab.bate_host, false)
                OR LOWER(COALESCE(ab.nome, '')) LIKE v_search_like ESCAPE '\'
                OR LOWER(COALESCE(ab.cidade, '')) LIKE v_search_like ESCAPE '\'
                OR LOWER(COALESCE(ab.estado, '')) LIKE v_search_like ESCAPE '\'
                OR LOWER(COALESCE(ab.gestor_email, '')) LIKE v_search_like ESCAPE '\'
                OR LOWER(COALESCE(ab.gestor_nome, '')) LIKE v_search_like ESCAPE '\'
                OR LOWER(COALESCE(ab.gestor_telefone, '')) LIKE v_search_like ESCAPE '\'
            )
    )
    SELECT
        f.id,
        f.usuario_id,
        f.nome,
        f.slug,
        f.cidade,
        f.estado,
        f.foto_url,
        f.logo_url,
        f.limite_quadras,
        f.plano_nome,
        f.ativa,
        f.criado_em,
        f.gestor_email,
        f.gestor_nome,
        f.gestor_telefone,
        COUNT(*) OVER() AS total_filtered
    FROM filtradas f
    ORDER BY
        CASE WHEN v_sort = 'alertas_primeiro' THEN f.prioridade_noc ELSE 0 END ASC,
        CASE WHEN v_sort = 'alertas_primeiro' THEN -(f.totens_camera_off * 10 + f.totens_offline * 5 + f.fila_offline_total) ELSE 0 END ASC,
        CASE WHEN v_sort = 'criado_desc' THEN EXTRACT(EPOCH FROM COALESCE(f.criado_em, TO_TIMESTAMP(0))) ELSE 0 END DESC,
        LOWER(f.nome) ASC
    LIMIT v_page_size
    OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_noc_listar_arenas(TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_noc_listar_arenas(TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT) TO service_role;
