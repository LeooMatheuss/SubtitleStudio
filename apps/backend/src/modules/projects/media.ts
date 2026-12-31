import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { notFound } from '../../utils/errors.js';
import { ACTIVE_PROJECT_STATUSES } from '../../database/types.js';
import { assertValidId, safeJoin } from '../../utils/paths.js';

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.flac': 'audio/flac', '.ogg': 'audio/ogg',
};

const RANGE_RE = /^bytes=(\d*)-(\d*)$/;
const CHUNK_CAP = 8 * 1024 * 1024; // 8 MB por resposta parcial

const fileSize = (file: string): number | null => {
  try {
    return fs.statSync(file).size;
  } catch {
    return null;
  }
};

/** Streaming do arquivo de mídia do projeto com suporte a Range (seek no player). */
export function registerMediaRoutes(app: FastifyInstance, ctx: AppContext) {
  const savedVideoPath = (p: { outputFolder: string | null; outputVideo: string | null }) =>
    (p.outputFolder && p.outputVideo ? safeJoin(ctx.config.paths.output, p.outputFolder, p.outputVideo) : null);

  // Vídeos em legendagem e já salvos em "Meus Projetos" (só os que ainda existem no disco).
  app.get('/api/videos', async () => {
    const processing = ctx.db.projects.list({ status: [...ACTIVE_PROJECT_STATUSES], limit: 200 }).items;
    const ready = ctx.db.projects.list({ limit: 1000 }).items.flatMap((project) => {
      const file = savedVideoPath(project);
      const size = file ? fileSize(file) : null;
      return size === null ? [] : [{ project, videoSizeBytes: size }];
    }).sort((a, b) => (b.project.videoSavedAt ?? '').localeCompare(a.project.videoSavedAt ?? ''));
    return { processing, ready, outputRoot: ctx.config.paths.output };
  });

  // Download do vídeo legendado.
  app.get('/api/projects/:id/video', async (req, reply) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = ctx.db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const file = savedVideoPath(project);
    const size = file ? fileSize(file) : null;
    if (!file || size === null) throw notFound('Vídeo legendado');
    return reply
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(project.outputVideo!)}`)
      .header('Content-Length', size)
      .type('video/mp4')
      .send(fs.createReadStream(file));
  });

  app.get('/api/projects/:id/media', async (req, reply) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = ctx.db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const filePath = safeJoin(ctx.config.paths.projects, id, project.storedFilename);
    let total: number;
    try {
      total = fs.statSync(filePath).size;
    } catch {
      throw notFound('Arquivo de mídia');
    }
    const mime = MIME[path.extname(project.storedFilename).toLowerCase()] ?? 'application/octet-stream';

    reply.header('Accept-Ranges', 'bytes');
    const range = RANGE_RE.exec(req.headers.range ?? '');
    if (range) {
      let start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2] || 0));
      let end = range[1] && range[2] ? Number(range[2]) : total - 1;
      if (range[1] === '') { start = Math.max(0, total - Number(range[2])); end = total - 1; }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || start < 0) {
        return reply.code(416).header('Content-Range', `bytes */${total}`).send();
      }
      end = Math.min(end, total - 1, start + CHUNK_CAP - 1);
      return reply
        .code(206)
        .header('Content-Range', `bytes ${start}-${end}/${total}`)
        .header('Content-Length', end - start + 1)
        .type(mime)
        .send(fs.createReadStream(filePath, { start, end }));
    }
    return reply.header('Content-Length', total).type(mime).send(fs.createReadStream(filePath));
  });
}
