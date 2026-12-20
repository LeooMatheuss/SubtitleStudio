import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app.js';
import { probeOllama } from '../src/modules/translation/ollama.js';

type Internals = { resolveProvider: (id: string, s: unknown) => { id: string } };

describe('tradutor padrão e licença (LIC-001)', () => {
  let t: TestApp | undefined;
  let server: http.Server | undefined;
  afterEach(async () => {
    await t?.close(); t = undefined;
    await new Promise<void>((r) => (server ? server.close(() => r()) : r())); server = undefined;
  });

  it('padrão: Ollama com qwen2.5:7b (Apache 2.0); NLLB permitido por padrão', async () => {
    t = createTestApp();
    const res = (await t.call({ method: 'GET', url: '/api/settings' })).json();
    expect(res.settings.translation).toMatchObject({ provider: 'ollama', ollamaModel: 'qwen2.5:7b' });
    expect(res.capabilities).toEqual({ allowNonCommercialModels: true });
    expect((await t.call({ method: 'PATCH', url: '/api/settings', payload: { translation: { provider: 'nllb' } } })).statusCode).toBe(200);
  });

  describe('ALLOW_NONCOMMERCIAL_MODELS=false', () => {
    const make = () => createTestApp({ ALLOW_NONCOMMERCIAL_MODELS: 'false' });

    it('recusa NLLB nas configurações, no processamento e no download do modelo', async () => {
      t = make();
      expect((await t.call({ method: 'GET', url: '/api/settings' })).json().capabilities.allowNonCommercialModels).toBe(false);
      const patch = await t.call({ method: 'PATCH', url: '/api/settings', payload: { translation: { provider: 'nllb' } } });
      expect(patch.statusCode).toBe(400);
      expect(patch.json().error).toBe('noncommercial_disabled');
      expect(t.settings.get().translation.provider).toBe('ollama');

      const p = t.createProject();
      const proc = await t.call({ method: 'POST', url: `/api/projects/${p.id}/process`, payload: { provider: 'nllb' } });
      expect(proc.statusCode).toBe(400);
      expect(proc.json().error).toBe('noncommercial_disabled');

      const dl = await t.call({ method: 'POST', url: '/api/models/download', payload: { kind: 'translation', id: 'nllb-200-distilled-600M' } });
      expect(dl.statusCode).toBe(400);
      expect(dl.json().error).toBe('noncommercial_disabled');
    });

    it('o runner não cai no NLLB: provedor desconhecido usa o das configurações; NLLB explícito falha', () => {
      t = make();
      const internals = t.queue as unknown as Internals;
      expect(internals.resolveProvider('none', t.settings.get()).id).toBe('ollama');
      expect(() => internals.resolveProvider('nllb', t!.settings.get())).toThrow(/CC-BY-NC/);
    });
  });

  it('com NLLB permitido, um projeto gravado como "none" segue a configuração (antes ia sempre para o NLLB)', () => {
    t = createTestApp();
    const internals = t.queue as unknown as Internals;
    expect(internals.resolveProvider('none', t.settings.get()).id).toBe('ollama');
    t.settings.update({ translation: { provider: 'nllb' } });
    expect(internals.resolveProvider('none', t.settings.get()).id).toBe('nllb');
  });

  it('/api/translation/status e probeOllama: modelo instalado, ausente e Ollama fora do ar', async () => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url === '/api/tags' ? { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3' }] } : {}));
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    expect(await probeOllama(url, 'qwen2.5:7b')).toEqual({ reachable: true, models: ['qwen2.5:7b', 'llama3'], modelInstalled: true });
    expect((await probeOllama(url, 'llama3:latest')).modelInstalled).toBe(true);
    expect((await probeOllama(url, 'qwen2.5:14b')).modelInstalled).toBe(false);
    expect(await probeOllama('http://127.0.0.1:1', 'x', 500)).toEqual({ reachable: false, models: [], modelInstalled: false });

    t = createTestApp({ OLLAMA_URL: url });
    const status = (await t.call({ method: 'GET', url: '/api/translation/status' })).json();
    expect(status).toMatchObject({ provider: 'ollama', allowNonCommercialModels: true, ollama: { url, model: 'qwen2.5:7b', reachable: true, modelInstalled: true } });
  });
});
