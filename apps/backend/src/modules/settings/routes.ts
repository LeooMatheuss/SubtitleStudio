import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { LANGUAGE_OPTIONS } from './schema.js';

export function registerSettingsRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/settings', async () => ({ settings: ctx.settings.get(), languages: LANGUAGE_OPTIONS }));

  app.patch('/api/settings', async (req) => {
    return { settings: ctx.settings.update(req.body) };
  });
}
