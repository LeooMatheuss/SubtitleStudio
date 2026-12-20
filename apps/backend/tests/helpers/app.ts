import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { loadConfig, type AppConfig } from '../../src/config/env.js';
import { createDatabase, type AppDatabase } from '../../src/database/index.js';
import { DEFAULT_SUBTITLE_STYLE, type Project, type ProjectCreate } from '../../src/database/types.js';
import { SettingsService } from '../../src/modules/settings/service.js';
import { QueueRunner } from '../../src/modules/queue/runner.js';
import { buildServer, type AppContext } from '../../src/server.js';
import { newId } from '../../src/utils/paths.js';

export interface TestApp {
  tmp: string;
  config: AppConfig;
  db: AppDatabase;
  settings: SettingsService;
  ctx: AppContext;
  app: FastifyInstance;
  queue: QueueRunner;
  /** app.inject com Host local (exigido pelo hook de segurança). */
  call: (opts: InjectOptions) => Promise<LightMyRequestResponse>;
  createProject: (patch?: Partial<ProjectCreate>) => Project;
  close: () => Promise<void>;
}

/**
 * Monta o servidor na MESMA ordem de src/index.ts (buildServer antes do QueueRunner),
 * com SQLite em memória e STORAGE_DIR/OUTPUT_DIR temporários. O loop da fila não é iniciado.
 */
export function createTestApp(env: Record<string, string> = {}, opts: { frontendDist?: string } = {}): TestApp {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-test-'));
  const config = loadConfig({ STORAGE_DIR: tmp, OUTPUT_DIR: path.join(tmp, 'out'), LOG_LEVEL: 'silent', ...env });
  if (opts.frontendDist) config.paths.frontendDist = opts.frontendDist;
  for (const dir of [config.paths.projects, config.paths.temporary, config.paths.output]) fs.mkdirSync(dir, { recursive: true });
  const db = createDatabase(':memory:');
  const settings = new SettingsService(db.settings);
  const ctx = { config, db, settings } as AppContext;
  const app = buildServer(ctx);
  ctx.log = app.log;
  const queue = new QueueRunner(config, db, settings, app.log);
  ctx.queue = queue;

  const call: TestApp['call'] = (opts) => app.inject({
    ...opts,
    headers: { host: 'localhost:3000', ...opts.headers },
  });

  const createProject = (patch: Partial<ProjectCreate> = {}): Project => {
    const id = patch.id ?? newId();
    fs.mkdirSync(path.join(config.paths.projects, id), { recursive: true });
    return db.projects.create({
      id, name: 'video', originalFilename: 'video.mp4', storedFilename: 'source.mp4',
      fileHash: 'hash', duplicateOf: null, sizeBytes: 1, durationSec: 10, width: 1280, height: 720,
      hasVideo: true, hasAudio: true, container: 'mp4', sourceLanguage: 'auto', detectedLanguage: null,
      languageProbability: null, targetLanguage: 'pt-BR', transcriptionModel: null, translationProvider: null,
      status: 'imported', stageMessage: '', progress: 0, error: null,
      subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE }, processingStartedAt: null, processingFinishedAt: null,
      ...patch,
    } as ProjectCreate);
  };

  const close = async () => {
    queue.stop();
    await app.close();
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };

  return { tmp, config, db, settings, ctx, app, queue, call, createProject, close };
}
