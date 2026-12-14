import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { exigirSuperAdminApi } from '@/lib/adminRouteAuth';
import { verificarRateLimit } from '@/lib/rateLimit';
import { isValidUuid } from '@/lib/validators';

const ALLOWED_ACTIONS = new Set([
  'status',
  'logs',
  'restart_camera',
  'reconnect_wifi',
  'update_totem',
  'restart_service',
  'reboot',
]);

/**
 * GET /api/admin/dispositivos/commands?dispositivoId=...
 * Lista os últimos 20 comandos remotos de um totem para exibição no Terminal NOC.
 */
export async function GET(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_cmd_get',
    identificador: user.id,
    limite: 60,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const dispositivoId = searchParams.get('dispositivoId') || '';
  if (!isValidUuid(dispositivoId)) {
    return NextResponse.json({ error: 'ID do dispositivo inválido.' }, { status: 400 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('totem_commands')
      .select('id, action, status, output, created_at, executed_at')
      .eq('dispositivo_id', dispositivoId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error && error.code === '42P01') {
      return NextResponse.json({ commands: [], tabelaAusente: true });
    }
    if (error) throw error;

    return NextResponse.json({ commands: data || [], tabelaAusente: false });
  } catch (err) {
    console.error('Erro em GET /api/admin/dispositivos/commands:', err);
    return NextResponse.json({ error: 'Falha ao consultar comandos remotos.' }, { status: 500 });
  }
}

/**
 * POST /api/admin/dispositivos/commands
 * Enfileira um comando remoto da allowlist para execução segura pelo totem no próximo heartbeat.
 */
export async function POST(request) {
  const { user, errorResponse } = await exigirSuperAdminApi(request);
  if (errorResponse) return errorResponse;

  const rl = await verificarRateLimit(request, {
    chave: 'admin_disp_cmd_post',
    identificador: user.id,
    limite: 15,
    janelaMs: 60_000,
  });
  if (!rl.permitido) {
    return NextResponse.json(
      { error: 'Muitas requisições. Aguarde um instante.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSegundos) } }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const dispositivoId = body?.dispositivo_id || '';
    const action = typeof body?.action === 'string' ? body.action.trim() : '';

    if (!isValidUuid(dispositivoId)) {
      return NextResponse.json({ error: 'ID do dispositivo inválido.' }, { status: 400 });
    }
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json({ error: 'Ação não permitida.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin
      .from('totem_commands')
      .insert([
        {
          dispositivo_id: dispositivoId,
          action,
          status: 'pending',
          created_by: user?.id || null,
        },
      ])
      .select('id, action, status, output, created_at, executed_at')
      .single();

    if (error && error.code === '42P01') {
      return NextResponse.json(
        { error: 'Execute a migração V7 (totem_commands) no Supabase primeiro.' },
        { status: 400 }
      );
    }
    if (error) throw error;

    return NextResponse.json({ command: data }, { status: 201 });
  } catch (err) {
    console.error('Erro em POST /api/admin/dispositivos/commands:', err);
    return NextResponse.json({ error: 'Falha ao enfileirar comando remoto.' }, { status: 500 });
  }
}
