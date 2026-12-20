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

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Sem cabeçalho Origin (curl, scripts locais, fetch do Node) a requisição é aceita: navegadores
 * sempre o enviam em requisições de outra origem. Com Origin, o host precisa ser local e permitido.
 */
export function isAllowedOrigin(origin: string | undefined, allowedHosts: string[]): boolean {
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && allowedHosts.includes(url.hostname.toLowerCase());
  } catch {
    return false; // inclui "null" (iframes sandbox, file://)
  }
}

export function buildServer(ctx: AppContext): FastifyInstance {
  const app = Fastify({
    logger: { level: ctx.config.logLevel },
    trustProxy: false,
    bodyLimit: 64 * 1024,
  });
  ctx.log = app.log;

  // Proteção contra DNS rebinding (Host) e contra requisições disparadas por outros sites
  // abertos no navegador (Origin) — a API não tem autenticação e depende disso (SEC-002).
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').split(':')[0]!.toLowerCase();
    if (!host || !ctx.config.allowedHosts.includes(host)) {
      return reply.code(403).send({ error: 'host_not_allowed', message: 'Acesso permitido apenas via localhost' });
    }
    if (!SAFE_METHODS.has(req.method) && !isAllowedOrigin(req.headers.origin, ctx.config.allowedHosts)) {
      return reply.code(403).send({ error: 'origin_not_allowed', message: 'Requisição de outra origem recusada' });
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
    if (status >= 500) {
      // Nunca repassar códigos/mensagens de bibliotecas (ex.: SQLITE_ERROR) ao cliente.
      req.log.error({ err }, 'erro interno');
      return reply.code(status).send({ error: 'internal_error', message: 'Erro interno do servidor' });
    }
    return reply.code(status).send({ error: anyErr.code ?? 'request_error', message: anyErr.message ?? 'Erro' });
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
