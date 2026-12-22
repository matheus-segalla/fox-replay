import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { createClient } from '@supabase/supabase-js';
import { log } from './logger.js';
import { processSingleJob } from './worker.js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const WORKER_CONCURRENCY = Math.max(1, parseInt(process.env.WORKER_CONCURRENCY || '1', 10));
const POLL_INTERVAL_MS = Math.max(250, parseInt(process.env.POLL_INTERVAL_MS || '500', 10));
const JOB_TIMEOUT_MS = Math.max(30_000, parseInt(process.env.JOB_TIMEOUT_MS || '240000', 10));
const HEALTH_PORT = parseInt(process.env.PORT || '8080', 10);
const HEALTH_HOST = (process.env.HEALTH_HOST || '127.0.0.1').trim();
const HEALTH_TOKEN = (process.env.HEALTH_TOKEN || '').trim();
const HEALTH_CACHE_TTL_MS = 10_000;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  log('error', 'Variáveis obrigatórias ausentes: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const workerId = `${os.hostname()}-${crypto.randomBytes(4).toString('hex')}`;
const SUPABASE_FETCH_TIMEOUT_MS = 30_000;
const SUPABASE_STORAGE_TIMEOUT_MS = 120_000;

function fetchComTimeout(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || '';
  const timeoutMs = url.includes('/storage/v1/object/')
    ? SUPABASE_STORAGE_TIMEOUT_MS
    : SUPABASE_FETCH_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
  return fetch(input, { ...init, signal });
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: fetchComTimeout },
});

let shuttingDown = false;
let activeJobs = 0;

const metrics = {
  completedJobs: 0,
  prerenderCompleted: 0,
  manualCompleted: 0,
  failedJobs: 0,
  r2UploadFailures: 0,
  totalDurationMs: 0,
  lastError: null,
};

let cachedPendingQueue = { value: null, updatedAt: 0 };

function compararTokenSeguro(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function autorizarHealthRequest(req) {
  if (!HEALTH_TOKEN) return true;
  const headerToken = String(req.headers['x-health-token'] || '').trim();
  if (headerToken && compararTokenSeguro(headerToken, HEALTH_TOKEN)) return true;
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ') && compararTokenSeguro(auth.slice(7).trim(), HEALTH_TOKEN)) {
    return true;
  }
  return false;
}

async function obterPendingQueueComCache() {
  const agora = Date.now();
  if (agora - cachedPendingQueue.updatedAt < HEALTH_CACHE_TTL_MS) {
    return cachedPendingQueue.value;
  }
  try {
    const { count } = await supabase
      .from('video_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');
    cachedPendingQueue = { value: count ?? null, updatedAt: agora };
  } catch {
    cachedPendingQueue = { value: cachedPendingQueue.value, updatedAt: agora };
  }
  return cachedPendingQueue.value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function workerSlot(slotIndex) {
  const slotWorkerId = `${workerId}#${slotIndex}`;
  const idleDelays = [
    POLL_INTERVAL_MS,
    Math.max(POLL_INTERVAL_MS, 1000),
    Math.max(POLL_INTERVAL_MS, 2000),
    Math.max(POLL_INTERVAL_MS, 5000),
  ];
  let idleStep = 0;

  if (WORKER_CONCURRENCY > 1 && slotIndex > 1) {
    const staggerMs = Math.floor(((slotIndex - 1) * POLL_INTERVAL_MS) / WORKER_CONCURRENCY);
    if (staggerMs > 0) {
      await sleep(staggerMs);
    }
  }
  while (!shuttingDown) {
    try {
      const { data: jobs, error } = await supabase.rpc('claim_next_video_job', {
        p_worker_id: slotWorkerId,
        p_lock_timeout_seconds: Math.ceil(JOB_TIMEOUT_MS / 1000) + 60,
      });

      if (error) {
        log('error', 'Erro ao consultar fila claim_next_video_job', { err: error.message });
        await sleep(idleDelays[idleStep]);
        idleStep = Math.min(idleStep + 1, idleDelays.length - 1);
        continue;
      }

      const job = Array.isArray(jobs) ? jobs[0] : jobs;
      if (!job) {
        await sleep(idleDelays[idleStep]);
        idleStep = Math.min(idleStep + 1, idleDelays.length - 1);
        continue;
      }

      idleStep = 0;
      activeJobs += 1;
      try {
        await processSingleJob({
          supabase,
          supabaseUrl: SUPABASE_URL,
          job,
          workerId: slotWorkerId,
          jobTimeoutMs: JOB_TIMEOUT_MS,
          metrics,
        });
      } finally {
        activeJobs -= 1;
      }
    } catch (err) {
      log('error', 'Erro inesperado no loop do slot', { slotIndex, err: err?.message || String(err) });
      await sleep(idleDelays[idleStep]);
      idleStep = Math.min(idleStep + 1, idleDelays.length - 1);
    }
  }
}

const healthServer = http.createServer(async (req, res) => {
  if (req.url === '/health' || req.url === '/') {
    if (!autorizarHealthRequest(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
      return;
    }

    const pendingCount = await obterPendingQueueComCache();
    res.writeHead(shuttingDown ? 503 : 200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: !shuttingDown,
        concurrency: WORKER_CONCURRENCY,
        pollIntervalMs: POLL_INTERVAL_MS,
        activeJobs,
        pendingQueue: pendingCount,
        completedJobs: metrics.completedJobs,
        prerenderCompleted: metrics.prerenderCompleted,
        manualCompleted: metrics.manualCompleted,
        failedJobs: metrics.failedJobs,
        r2UploadFailures: metrics.r2UploadFailures,
        avgExportMs:
          metrics.completedJobs > 0
            ? Math.round(metrics.totalDurationMs / metrics.completedJobs)
            : 0,
        uptimeSeconds: Math.round(process.uptime()),
      })
    );
    return;
  }
  res.writeHead(404);
  res.end();
});

healthServer.listen(HEALTH_PORT, HEALTH_HOST, () => {
  log('info', 'Healthcheck HTTP ativo', { host: HEALTH_HOST, port: HEALTH_PORT });
});

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('info', `Sinal ${signal} recebido. Aguardando ${activeJobs} jobs ativos finalizarem...`);
  while (activeJobs > 0) {
    await sleep(500);
  }
  healthServer.close(() => {});
  log('info', 'Worker finalizado com segurança.');
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

log('info', 'FOX Replay Video Worker (both_on_demand) iniciado', {
  workerId,
  concurrency: WORKER_CONCURRENCY,
  pollIntervalMs: POLL_INTERVAL_MS,
});

await Promise.all(
  Array.from({ length: WORKER_CONCURRENCY }, (_, idx) => workerSlot(idx + 1))
);
