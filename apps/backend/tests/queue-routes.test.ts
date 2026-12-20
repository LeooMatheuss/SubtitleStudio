import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config/env.js';
import { createDatabase, type AppDatabase } from '../src/database/index.js';
import { SettingsService } from '../src/modules/settings/service.js';
import { QueueRunner } from '../src/modules/queue/runner.js';
import { buildServer, type AppContext } from '../src/server.js';

/**
 * Regressão ENG-001: monta o servidor na MESMA ordem de src/index.ts
 * (buildServer antes de criar o QueueRunner). O loop da fila não é iniciado.
 */
describe('rotas da fila', () => {
  let tmp: string;
  let db: AppDatabase;
  let app: FastifyInstance;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-queue-'));
    const config = loadConfig({ STORAGE_DIR: tmp, OUTPUT_DIR: path.join(tmp, 'out'), LOG_LEVEL: 'silent' });
    db = createDatabase(':memory:');
    const settings = new SettingsService(db.settings);
    const ctx = { config, db, settings } as AppContext;
    app = buildServer(ctx);
    ctx.log = app.log;
    ctx.queue = new QueueRunner(config, db, settings, app.log);
  });

  afterEach(async () => {
    await app.close();
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const call = (method: 'GET' | 'POST', url: string) => app.inject({ method, url, headers: { host: 'localhost' } });

  it('lista a fila vazia', async () => {
    const res = await call('GET', '/api/queue');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paused: false, running: 0, lowMemory: false, jobs: [] });
  });

  it('pausa e retoma a fila', async () => {
    const pause = await call('POST', '/api/queue/pause');
    expect(pause.statusCode).toBe(200);
    expect(pause.json()).toEqual({ paused: true });
    expect((await call('GET', '/api/queue')).json().paused).toBe(true);

    const resume = await call('POST', '/api/queue/resume');
    expect(resume.statusCode).toBe(200);
    expect(resume.json()).toEqual({ paused: false });
    expect((await call('GET', '/api/queue')).json().paused).toBe(false);
  });
});
