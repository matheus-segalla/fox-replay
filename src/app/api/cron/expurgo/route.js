import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { compararSeguro } from '@/lib/totemAuth';
import { removerArquivosReplays } from '@/lib/mediaCleanup';

async function executarExpurgo(request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: 'CRON_SECRET não configurado no servidor.' },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!compararSeguro(token, cronSecret)) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();

    // 1. Expurga registros de replays > 5 dias (preservando os favoritados)
    const { data: removidos, error: errExpurgo } = await supabaseAdmin.rpc(
      'expurgar_replays_antigos'
    );

    if (errExpurgo) throw errExpurgo;

    const listaRemovidos = Array.isArray(removidos) ? removidos : [];

    // 2. Remove arquivos .mp4 (originais + exportações) e .jpg do Supabase Storage e/ou Cloudflare R2
    const urls = [];
    const keys = [];
    for (const item of listaRemovidos) {
      if (item.raw_key) keys.push(item.raw_key);
      if (Array.isArray(item.export_keys)) {
        keys.push(...item.export_keys);
      }
      urls.push(item.video_url, item.raw_video_url, item.thumbnail_url);
    }

    const arquivosRemovidosStorage = await removerArquivosReplays({
      supabaseAdmin,
      urls,
      keys,
    });

    // 3. Limpa sessões antigas de pareamento expiradas (> 24h) e jobs concluídos (> 7 dias)
    const limitePareamento = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: pareamentosRemovidos } = await supabaseAdmin
      .from('pareamentos')
      .delete()
      .lt('expira_em', limitePareamento)
      .select('id');

    const limiteJobs = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await supabaseAdmin
        .from('video_jobs')
        .delete()
        .in('status', ['completed', 'failed'])
        .lt('criado_em', limiteJobs);
    } catch {}

    // 4. Expurga logs antigos de telemetria dos totens (padrão: 30 dias)
    const diasRetencaoParsed = parseInt(process.env.TOTEM_LOGS_RETENTION_DAYS || '30', 10);
    const diasRetencaoLogs =
      Number.isInteger(diasRetencaoParsed) && diasRetencaoParsed >= 1 && diasRetencaoParsed <= 365
        ? diasRetencaoParsed
        : 30;
    const limiteTotemLogs = new Date(
      Date.now() - diasRetencaoLogs * 24 * 60 * 60 * 1000
    ).toISOString();

    let totemLogsLimpos = 0;
    try {
      const { count, error: errTotemLogs } = await supabaseAdmin
        .from('totem_logs')
        .delete({ count: 'exact' })
        .lt('criado_em', limiteTotemLogs);

      if (errTotemLogs && errTotemLogs.code !== '42P01') {
        console.error('Erro ao expurgar totem_logs:', errTotemLogs);
      } else {
        totemLogsLimpos = count || 0;
      }
    } catch {}

    return NextResponse.json({
      ok: true,
      replaysRemovidos: listaRemovidos.length,
      arquivosRemovidosStorage,
      pareamentosLimpos: pareamentosRemovidos?.length || 0,
      totemLogsLimpos,
    });
  } catch (err) {
    console.error('Erro em /api/cron/expurgo:', err);
    return NextResponse.json(
      { error: 'Falha ao executar rotina de expurgo.' },
      { status: 500 }
    );
  }
}

export async function GET(request) {
  return executarExpurgo(request);
}

export async function POST(request) {
  return executarExpurgo(request);
}
