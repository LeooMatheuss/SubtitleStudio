import fs from 'node:fs';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { ffmpegVersion } from '../media/ffmpeg.js';
import { assertProviderAllowed } from '../translation/policy.js';

interface DownloadState { id: string; kind: string; status: 'running' | 'done' | 'failed'; progress: number; error?: string }

const downloads = new Map<string, DownloadState>();

const downloadSchema = z.object({
  kind: z.enum(['whisper', 'translation']),
  id: z.string().regex(/^[\w.-]{1,60}$/),
});

/** Cada consulta ao diagnóstico inicia o worker Python e o FFmpeg: reaproveita por este tempo (PERF-001). */
export const SYSTEM_INFO_TTL_MS = 60_000;

interface ProbeCache { at: number; workerInfo: Record<string, unknown> | null; workerError: string | null; ffmpeg: string | null }

export function registerSystemRoutes(app: FastifyInstance, ctx: AppContext) {
  const { config, log } = ctx;
  const worker = () => ctx.queue.getWorker();
  let cache: ProbeCache | null = null;
  let pending: Promise<ProbeCache> | null = null;

  const probe = async (): Promise<ProbeCache> => {
    let workerInfo: Record<string, unknown> | null = null;
    let workerError: string | null = null;
    try {
      workerInfo = await worker().systemInfo();
    } catch (err) {
      workerError = err instanceof Error ? err.message : String(err);
    }
    return { at: Date.now(), workerInfo, workerError, ffmpeg: await ffmpegVersion(config.ffmpegBin, log) };
  };

  app.get('/api/system/info', async (req) => {
    const refresh = (req.query as { refresh?: string } | undefined)?.refresh === '1';
    if (refresh || !cache || Date.now() - cache.at > SYSTEM_INFO_TTL_MS) {
      // Requisições simultâneas compartilham a mesma execução do worker.
      pending ??= probe().finally(() => { pending = null; });
      cache = await pending;
    }
    const { workerInfo, workerError, ffmpeg } = cache;
    let disk: { free: number; total: number } | null = null;
    try {
      const st = fs.statfsSync(config.paths.storage);
      disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
    } catch { /* opcional */ }
    return {
      version: config.version,
      ffmpeg,
      paths: { storage: config.paths.storage, output: config.paths.output },
      ollamaUrl: config.ollamaUrl,
      worker: workerInfo,
      workerError,
      disk,
    };
  });

  app.get('/api/models', async () => {
    try {
      const models = await worker().listModels();
      return { ...models, downloads: [...downloads.values()] };
    } catch (err) {
      return { whisper: [], translation: [], downloads: [...downloads.values()], workerError: err instanceof Error ? err.message : String(err) };
    }
  });

  app.post('/api/models/download', async (req) => {
    const body = downloadSchema.parse(req.body ?? {});
    // O único modelo de tradução do catálogo é o NLLB-200 (CC-BY-NC): bloqueado fora do uso não comercial.
    if (body.kind === 'translation') assertProviderAllowed('nllb', config.allowNonCommercialModels);
    const key = `${body.kind}:${body.id}`;
    const existing = downloads.get(key);
    if (existing?.status === 'running') return { download: existing };
    const state: DownloadState = { id: body.id, kind: body.kind, status: 'running', progress: 0 };
    downloads.set(key, state);
    void worker().downloadModel(body.kind, body.id, (f) => { state.progress = f; })
      .then(() => { state.status = 'done'; state.progress = 1; })
      .catch((err) => { state.status = 'failed'; state.error = err instanceof Error ? err.message : String(err); });
    return { download: state };
  });
}
