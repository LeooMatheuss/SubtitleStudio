import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import { runProcess } from '../../services/process.js';
import { AppError } from '../../utils/errors.js';
import type { TranscriptSegment } from '../subtitles/types.js';

export interface WorkerEvent {
  event: 'progress' | 'result' | 'error';
  progress?: number;
  message?: string;
  data?: unknown;
  code?: string;
}

export interface TranscribeResult {
  language: string;
  language_probability: number;
  duration: number;
  model: string;
  device: string;
  compute_type: string;
  segments: (TranscriptSegment & { no_speech_prob?: number })[];
}

export interface ModelInfo {
  id: string;
  label: string;
  size_mb: number;
  description: string;
  installed: boolean;
  license?: string;
}

export class WorkerClient {
  constructor(
    private readonly config: AppConfig,
    private readonly log: FastifyBaseLogger,
  ) {}

  private script() {
    return path.join(this.config.workerDir, 'main.py');
  }

  /** Executa uma tarefa do worker e aguarda o evento "result". */
  async run<T>(
    task: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    onProgress?: (fraction: number, message: string) => void,
  ): Promise<T> {
    const request = JSON.stringify({ task, params, models_dir: this.config.paths.models });
    const state: { result: T | null; workerError: { code: string; message: string } | null } = {
      result: null,
      workerError: null,
    };
    const res = await runProcess(this.config.pythonBin, {
      args: [this.script()],
      stdin: request,
      signal,
      maxStdoutLines: 50_000,
      onStdoutLine: (line) => {
        let ev: WorkerEvent;
        try {
          ev = JSON.parse(line);
        } catch {
          return;
        }
        if (ev.event === 'progress' && onProgress) onProgress(ev.progress ?? 0, ev.message ?? '');
        if (ev.event === 'result') state.result = ev.data as T;
        if (ev.event === 'error') state.workerError = { code: ev.code ?? 'worker_error', message: ev.message ?? 'Erro no worker' };
      },
    }, this.log.child({ worker: task }));
    if (state.workerError) {
      const we = state.workerError;
      const status = we.code === 'model_not_installed' ? 409 : 500;
      throw new AppError(status, we.code, we.message);
    }
    if (res.code !== 0 && state.result === null) {
      throw new AppError(500, 'worker_failed', `Worker terminou com código ${res.code}: ${res.stderrTail.slice(-400)}`);
    }
    if (state.result === null) throw new AppError(500, 'worker_no_result', 'O worker não retornou resultado');
    return state.result;
  }

  transcribe(params: {
    audio_path: string; model: string; language: string; device: string; compute_type: string;
    threads: number; beam_size: number; vad: boolean; condition_on_previous_text: boolean;
  }, signal: AbortSignal | undefined, onProgress: (f: number, m: string) => void) {
    return this.run<TranscribeResult>('transcribe', params, signal, onProgress);
  }

  translate(texts: string[], sourceLanguage: string, targetLanguage: string,
    signal: AbortSignal | undefined, onProgress: (f: number, m: string) => void) {
    return this.run<{ translations: string[] }>('translate', {
      texts, source_language: sourceLanguage, target_language: targetLanguage,
    }, signal, onProgress);
  }

  systemInfo() {
    return this.run<Record<string, unknown>>('system_info', {}, undefined);
  }

  listModels() {
    return this.run<{ whisper: ModelInfo[]; translation: ModelInfo[] }>('list_models', {}, undefined);
  }

  downloadModel(kind: 'whisper' | 'translation', id: string, onProgress: (f: number, m: string) => void, signal?: AbortSignal) {
    return this.run('download_model', { kind, id }, signal, onProgress);
  }
}
