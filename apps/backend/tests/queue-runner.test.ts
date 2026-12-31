import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Job, Project } from '../src/database/types.js';
import { newId } from '../src/utils/paths.js';
import { createTestApp, type TestApp } from './helpers/app.js';

/** Acesso aos membros privados do runner usados nestes testes. */
interface RunnerInternals {
  execute(job: Job, signal: AbortSignal): Promise<void>;
  executeExport(job: Job, project: Project, signal: AbortSignal): Promise<void>;
  pipeline(project: Project, job: Job, signal: AbortSignal): Promise<void>;
}

const abortError = () => new DOMException('cancelado', 'AbortError');

describe('QueueRunner — exclusão concorrente (ENG-003)', () => {
  let t: TestApp;
  let internals: RunnerInternals;

  beforeEach(() => {
    t = createTestApp();
    internals = t.queue as unknown as RunnerInternals;
  });
  afterEach(() => t.close());

  it('não rejeita quando o projeto é excluído durante o processamento', async () => {
    const project = t.createProject();
    const job = t.queue.enqueue(project.id, {})!;
    internals.pipeline = async () => {
      t.db.projects.delete(project.id); // cascade remove o job
      throw abortError();
    };
    await expect(internals.execute(job, new AbortController().signal)).resolves.toBeUndefined();
    expect(t.db.projects.get(project.id)).toBeNull();
  });

  it('não rejeita em falha comum após a exclusão do projeto', async () => {
    const project = t.createProject();
    const job = t.queue.enqueue(project.id, {})!;
    internals.pipeline = async () => {
      t.db.projects.delete(project.id);
      throw new Error('worker caiu');
    };
    await expect(internals.execute(job, new AbortController().signal)).resolves.toBeUndefined();
  });

  it('não rejeita no salvamento de vídeo de um projeto já excluído', async () => {
    const project = t.createProject();
    const job = t.queue.enqueueExport(project.id)!;
    t.db.projects.delete(project.id);
    await expect(internals.executeExport({ ...job, id: newId() }, project, new AbortController().signal))
      .resolves.toBeUndefined();
  });

  it('falha comum ainda é registrada e reenfileirada uma vez', async () => {
    const project = t.createProject();
    const job = t.queue.enqueue(project.id, {})!;
    internals.pipeline = async () => { throw new Error('falhou'); };
    await internals.execute(job, new AbortController().signal);
    expect(t.db.jobs.get(job.id)?.status).toBe('queued');
    expect(t.db.projects.get(project.id)?.status).toBe('queued');
  });
});

describe('QueueRunner — configurações com efeito (ENG-004)', () => {
  let t: TestApp;
  let internals: RunnerInternals;
  beforeEach(() => {
    t = createTestApp();
    internals = t.queue as unknown as RunnerInternals;
  });
  afterEach(() => t.close());

  const fakeTranscript = (language: string) => ({
    language, language_probability: 0.99, duration: 3, model: 'small', device: 'cpu', compute_type: 'int8',
    segments: [{
      start: 0, end: 2, text: 'Olá pessoal.', confidence: 0.9, lowConfidence: false,
      words: [
        { start: 0, end: 0.8, word: ' Olá', probability: 0.9 },
        { start: 0.9, end: 2, word: ' pessoal.', probability: 0.9 },
      ],
    }],
  });

  it('envia idioma pedido e conditionOnPreviousText ao worker e grava SRT/VTT', async () => {
    t.settings.update({ transcription: { conditionOnPreviousText: false } });
    const project = t.createProject();
    const dir = path.join(t.config.paths.projects, project.id);
    fs.writeFileSync(path.join(dir, 'audio.wav'), ''); // pula a extração (sem FFmpeg)
    const calls: Record<string, unknown>[] = [];
    t.queue.getWorker().transcribe = (async (params: Record<string, unknown>) => {
      calls.push(params);
      return fakeTranscript('pt');
    }) as never;
    const job = t.queue.enqueue(project.id, { sourceLanguage: 'pt' })!;
    await internals.pipeline(t.db.projects.get(project.id)!, job, new AbortController().signal);

    expect(calls[0]).toMatchObject({ language: 'pt', condition_on_previous_text: false });
    const saved = t.db.projects.get(project.id)!;
    expect(saved.sourceLanguage).toBe('pt');
    expect(saved.translationProvider).toBe('none'); // pt → pt-BR: mesma língua base, sem tradução
    expect(fs.readdirSync(dir).filter((f) => /\.(srt|vtt)$/.test(f)).sort()).toEqual(['video.pt.srt', 'video.pt.vtt']);
    expect(t.db.segments.listByProject(project.id)).toHaveLength(1);
  });

  it('reprocessar usa o tradutor atual das configurações, não o da tentativa que falhou', async () => {
    t.settings.update({ translation: { provider: 'nllb' } });
    const project = t.createProject({ translationProvider: 'ollama' });
    const dir = path.join(t.config.paths.projects, project.id);
    fs.writeFileSync(path.join(dir, 'audio.wav'), '');
    fs.writeFileSync(path.join(dir, 'transcript.json'), JSON.stringify(fakeTranscript('en')));
    t.queue.getWorker().translate = (async (texts: string[]) => ({ translations: texts.map(() => 'Traduzido.') })) as never;
    const job = t.queue.enqueue(project.id, {})!;
    await internals.pipeline(t.db.projects.get(project.id)!, job, new AbortController().signal);
    expect(t.db.projects.get(project.id)!.translationProvider).toBe('nllb');
    expect(t.db.segments.listByProject(project.id)[0]!.translatedText).toBe('Traduzido.');
  });

  it('não inicia jobs com memória livre abaixo do limite', async () => {
    t.settings.update({ performance: { pauseOnLowMemoryMb: 1024 } });
    const project = t.createProject();
    t.queue.enqueue(project.id, {});
    internals.pipeline = async () => {};
    t.queue.freeMemory = () => 512 * 1024 * 1024;
    expect(await t.queue.tick()).toBeNull();
    expect(t.queue.isLowMemory()).toBe(true);
    expect(t.db.jobs.listByStatus(['queued'])).toHaveLength(1);

    t.queue.freeMemory = () => 4096 * 1024 * 1024;
    expect(await t.queue.tick()).not.toBeNull();
    expect(t.queue.isLowMemory()).toBe(false);
  });
});
