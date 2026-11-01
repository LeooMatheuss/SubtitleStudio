import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { ffmpegVersion } from '../media/ffmpeg.js';

interface DownloadState { id: string; kind: string; status: 'running' | 'done' | 'failed'; progress: number; error?: string }

const downloads = new Map<string, DownloadState>();

export function registerSystemRoutes(app: FastifyInstance, ctx: AppContext) {
  const { config, log } = ctx;
  const worker = () => ctx.queue.getWorker();

  app.get('/api/system/info', async () => {
    let workerInfo: Record<string, unknown> | null = null;
    let workerError: string | null = null;
    try {
      workerInfo = await worker().systemInfo();
    } catch (err) {
      workerError = err instanceof Error ? err.message : String(err);
    }
    let disk: { free: number; total: number } | null = null;
    try {
      const st = fs.statfsSync(config.paths.storage);
      disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
    } catch { /* opcional */ }
    return {
      version: config.version,
      ffmpeg: await ffmpegVersion(config.ffmpegBin, log),
      paths: { storage: config.paths.storage, exports: config.paths.exports, output: config.paths.output },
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
    const body = req.body as { kind?: string; id?: string };
    if (body.kind !== 'whisper' && body.kind !== 'translation') return { error: 'kind inválido' };
    if (!body.id || !/^[\w.\-]{1,60}$/.test(body.id)) return { error: 'id inválido' };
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
