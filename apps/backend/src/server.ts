import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import type { AppConfig } from './config/env.js';
import type { AppDatabase } from './database/index.js';
import { AppError } from './utils/errors.js';
import type { SettingsService } from './modules/settings/service.js';
import type { QueueRunner } from './modules/queue/runner.js';
import { registerUploadRoutes } from './modules/uploads/routes.js';
import { registerProjectRoutes } from './modules/projects/routes.js';
import { registerMediaRoutes } from './modules/projects/media.js';
import { registerQueueRoutes } from './modules/queue/routes.js';
import { registerSettingsRoutes } from './modules/settings/routes.js';
import { registerSystemRoutes } from './modules/system/routes.js';

export interface AppContext {
  config: AppConfig;
  db: AppDatabase;
  settings: SettingsService;
  queue: QueueRunner;
  log: FastifyInstance['log'];
}

export function buildServer(ctx: AppContext): FastifyInstance {
  const app = Fastify({
    logger: { level: ctx.config.logLevel },
    trustProxy: false,
    bodyLimit: 64 * 1024,
  });
  ctx.log = app.log;

  // Proteção contra DNS rebinding: só aceita hosts locais configurados.
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').split(':')[0]!.toLowerCase();
    if (host && !ctx.config.allowedHosts.includes(host)) {
      return reply.code(403).send({ error: 'host_not_allowed', message: 'Acesso permitido apenas via localhost' });
    }
  });

  app.register(fastifyMultipart, {
    limits: {
      fileSize: ctx.config.maxUploadBytes,
      files: ctx.config.maxBatchFiles + 10,
    },
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'validation_error', message: 'Parâmetros inválidos', details: err.issues.slice(0, 5) });
    }
    const anyErr = err as { statusCode?: number; code?: string; message?: string };
    const status = typeof anyErr.statusCode === 'number' ? anyErr.statusCode : 500;
    if (status >= 500) req.log.error({ err }, 'erro interno');
    return reply.code(status).send({
      error: anyErr.code ?? 'internal_error',
      message: status >= 500 ? 'Erro interno do servidor' : (anyErr.message ?? 'Erro'),
    });
  });

  registerUploadRoutes(app, ctx);
  registerProjectRoutes(app, ctx);
  registerMediaRoutes(app, ctx);
  registerQueueRoutes(app, ctx);
  registerSettingsRoutes(app, ctx);
  registerSystemRoutes(app, ctx);

  app.get('/api/health', async () => ({ ok: true, version: ctx.config.version }));

  // Frontend buildado + fallback SPA.
  const dist = ctx.config.paths.frontendDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.register(fastifyStatic, { root: dist, index: 'index.html' });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found', message: 'Rota não encontrada' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
