import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../../server.js';
import {
  LoginRateLimiter, SESSION_COOKIE, SessionSigner, passwordMatches, readCookie, resolveSessionSecret, sessionCookie,
} from './session.js';

/** Rotas da API acessíveis sem sessão. O frontend estático também é público (não contém dados). */
const PUBLIC_API = new Set(['/api/health', '/api/auth/status', '/api/auth/login', '/api/auth/logout']);

const loginSchema = z.object({ password: z.string().min(1).max(256) });

/**
 * Login por senha única (APP_PASSWORD). Sem senha configurada, o login fica desligado — seguro
 * apenas porque assertSafeBinding impede escutar fora da própria máquina nesse caso.
 */
export function registerAuth(app: FastifyInstance, ctx: AppContext): void {
  const { password, sessionTtlMs, cookieSecure } = ctx.config.auth;
  const signer = password ? new SessionSigner(resolveSessionSecret(ctx.config), password, sessionTtlMs) : null;
  const limiter = new LoginRateLimiter();
  const isAuthenticated = (cookieHeader: string | undefined) =>
    !signer || signer.verify(readCookie(cookieHeader, SESSION_COOKIE));

  if (signer) {
    app.addHook('onRequest', async (req, reply) => {
      const pathname = req.url.split('?')[0]!;
      if (!pathname.startsWith('/api/') || PUBLIC_API.has(pathname)) return;
      if (!isAuthenticated(req.headers.cookie)) {
        return reply.code(401).send({ error: 'unauthorized', message: 'Faça login para continuar' });
      }
    });
  }

  app.get('/api/auth/status', async (req) => ({
    enabled: !!signer,
    authenticated: isAuthenticated(req.headers.cookie),
  }));

  app.post('/api/auth/login', async (req, reply) => {
    if (!signer || !password) return { ok: true, enabled: false };
    const wait = limiter.blockedFor(req.ip);
    if (wait > 0) {
      return reply.code(429).header('Retry-After', String(wait))
        .send({ error: 'too_many_attempts', message: `Muitas tentativas. Tente de novo em ${Math.ceil(wait / 60)} min.` });
    }
    const body = loginSchema.parse(req.body ?? {});
    if (!passwordMatches(body.password, password)) {
      limiter.fail(req.ip);
      req.log.warn({ ip: req.ip }, 'login recusado');
      return reply.code(401).send({ error: 'invalid_password', message: 'Senha incorreta' });
    }
    limiter.reset(req.ip);
    const { token, maxAgeSec } = signer.issue();
    return reply.header('Set-Cookie', sessionCookie(token, maxAgeSec, cookieSecure)).send({ ok: true, enabled: true });
  });

  app.post('/api/auth/logout', async (_req, reply) =>
    reply.header('Set-Cookie', sessionCookie('', 0, cookieSecure)).send({ ok: true }));
}
