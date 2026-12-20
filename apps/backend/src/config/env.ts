import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

const schema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  ALLOWED_HOSTS: z.string().default('localhost,127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  STORAGE_DIR: z.string().default('./storage'),
  MODELS_DIR: z.string().optional(),
  OUTPUT_DIR: z.string().default('./Meus Projetos'),
  DATABASE_FILE: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10240),
  MAX_BATCH_FILES: z.coerce.number().int().min(1).max(100).default(100),
  PYTHON_BIN: z.string().default('./workers/transcription/.venv/bin/python'),
  WORKER_DIR: z.string().default('./workers/transcription'),
  FFMPEG_BIN: z.string().default('ffmpeg'),
  FFPROBE_BIN: z.string().default('ffprobe'),
  OLLAMA_URL: z.string().url().default('http://127.0.0.1:11434'),
  /** Tempo máximo de cada chamada ao Ollama (uma janela de ~15 legendas). */
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(1000).max(3_600_000).default(180_000),
});

/** Versão única do produto: `version` do package.json da raiz. */
const APP_VERSION = (JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as { version: string }).version;

const fromRoot = (p: string) => (path.isAbsolute(p) ? p : path.resolve(ROOT_DIR, p));
const resolveBin = (p: string) => (p.includes('/') ? fromRoot(p) : p);

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = schema.parse(env);
  const storageDir = fromRoot(e.STORAGE_DIR);
  return {
    host: e.HOST,
    port: e.PORT,
    allowedHosts: e.ALLOWED_HOSTS.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
    logLevel: e.LOG_LEVEL,
    paths: {
      root: ROOT_DIR,
      storage: storageDir,
      projects: path.join(storageDir, 'projects'),
      temporary: path.join(storageDir, 'temporary'),
      /** Pasta visível ao usuário com os vídeos legendados ("Meus Projetos/<nome>/"). */
      output: fromRoot(e.OUTPUT_DIR),
      models: e.MODELS_DIR ? fromRoot(e.MODELS_DIR) : path.join(storageDir, 'models'),
      database: e.DATABASE_FILE ? fromRoot(e.DATABASE_FILE) : path.join(storageDir, 'subtitle-studio.db'),
      frontendDist: path.join(ROOT_DIR, 'apps/frontend/dist'),
    },
    maxUploadBytes: Math.floor(e.MAX_UPLOAD_MB * 1024 * 1024),
    maxBatchFiles: e.MAX_BATCH_FILES,
    pythonBin: resolveBin(e.PYTHON_BIN),
    workerDir: fromRoot(e.WORKER_DIR),
    ffmpegBin: resolveBin(e.FFMPEG_BIN),
    ffprobeBin: resolveBin(e.FFPROBE_BIN),
    ollamaUrl: e.OLLAMA_URL.replace(/\/+$/, ''),
    ollamaTimeoutMs: e.OLLAMA_TIMEOUT_MS,
    version: APP_VERSION,
  };
}
