import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { LANGUAGE_OPTIONS } from './schema.js';
import { assertProviderAllowed } from '../translation/policy.js';
import { probeOllama } from '../translation/ollama.js';

export function registerSettingsRoutes(app: FastifyInstance, ctx: AppContext) {
  const allowNonCommercialModels = ctx.config.allowNonCommercialModels;

  app.get('/api/settings', async () => ({
    settings: ctx.settings.get(),
    languages: LANGUAGE_OPTIONS,
    capabilities: { allowNonCommercialModels },
  }));

  app.patch('/api/settings', async (req) => {
    const provider = (req.body as { translation?: { provider?: unknown } } | null)?.translation?.provider;
    assertProviderAllowed(typeof provider === 'string' ? provider : undefined, allowNonCommercialModels);
    return { settings: ctx.settings.update(req.body) };
  });

  // Situação do tradutor: a interface avisa antes de processar se o Ollama não estiver pronto.
  app.get('/api/translation/status', async () => {
    const { provider, ollamaModel } = ctx.settings.get().translation;
    return {
      provider,
      allowNonCommercialModels,
      ollama: { url: ctx.config.ollamaUrl, model: ollamaModel, ...(await probeOllama(ctx.config.ollamaUrl, ollamaModel)) },
    };
  });
}
