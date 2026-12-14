-- ============================================================================
-- Fox Replay — Migração 013: Índices de Performance (Auditoria V2 / TASK-05)
-- Escopo: Acelerar listagem pública de arenas, carregamento de quadras,
--         feed de replays por quadra/status, polling de comandos NOC e
--         galeria de favoritos do atleta.
-- Idempotente: utiliza apenas CREATE INDEX IF NOT EXISTS.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_arenas_ativa_nome
  ON public.arenas(nome)
  WHERE ativa = true;

CREATE INDEX IF NOT EXISTS idx_quadras_arena_nome
  ON public.quadras(arena_id, nome);

CREATE INDEX IF NOT EXISTS idx_replays_quadra_status_criado
  ON public.replays(quadra_id, criado_em DESC)
  WHERE status = 'ready';

CREATE INDEX IF NOT EXISTS idx_totem_commands_pending
  ON public.totem_commands(dispositivo_id, created_at ASC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_favoritos_usuario_criado
  ON public.favoritos(usuario_id, criado_em DESC);
