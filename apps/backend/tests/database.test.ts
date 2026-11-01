import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/database/index.js';
import { newId } from '../src/utils/paths.js';

const mkProject = (over: Record<string, unknown> = {}) => ({
  id: newId(), name: 'teste', originalFilename: 'teste.mp4', storedFilename: 'source.mp4',
  fileHash: 'abc', duplicateOf: null, sizeBytes: 1000, durationSec: 10, width: 320, height: 240,
  hasVideo: true, hasAudio: true, container: 'mov,mp4,m4a,3gp,3g2,mj2',
  sourceLanguage: 'auto', detectedLanguage: null, languageProbability: null, targetLanguage: 'pt-BR',
  transcriptionModel: null, translationProvider: null, status: 'imported' as const,
  stageMessage: null, progress: 0, error: null, subtitleStyle: {} as never,
  processingStartedAt: null, processingFinishedAt: null,
  ...over,
});

describe('database', () => {
  it('cria, lê, atualiza e remove projetos', () => {
    const db = createDatabase(':memory:');
    const p = db.projects.create(mkProject());
    expect(db.projects.get(p.id)?.originalFilename).toBe('teste.mp4');
    db.projects.update(p.id, { status: 'queued' });
    expect(db.projects.get(p.id)?.status).toBe('queued');
    db.projects.delete(p.id);
    expect(db.projects.get(p.id)).toBeNull();
  });

  it('detecta duplicados por hash', () => {
    const db = createDatabase(':memory:');
    const p1 = db.projects.create(mkProject());
    expect(db.projects.findByHash('abc')?.id).toBe(p1.id);
    expect(db.projects.findByHash('outro')).toBeNull();
  });

  it('requeueInterrupted reenfileira jobs running', () => {
    const db = createDatabase(':memory:');
    const p = db.projects.create(mkProject());
    const job = db.jobs.create({ id: newId(), projectId: p.id, type: 'process', options: {} });
    db.jobs.update(job.id, { status: 'running', startedAt: new Date().toISOString() });
    expect(db.jobs.requeueInterrupted()).toBe(1);
    expect(db.jobs.get(job.id)?.status).toBe('queued');
    expect(db.jobs.nextQueued()?.id).toBe(job.id);
  });

  it('substitui segmentos do projeto preservando ordem', () => {
    const db = createDatabase(':memory:');
    const p = db.projects.create(mkProject());
    const segs = [0, 1].map((i) => ({
      id: newId(), idx: i, startMs: i * 1000, endMs: i * 1000 + 500,
      sourceText: `orig ${i}`, translatedText: `trad ${i}`, speaker: null,
      confidence: 0.9, lowConfidence: false, reviewStatus: 'pending' as const,
    }));
    db.segments.replaceForProject(p.id, segs);
    const list = db.segments.listByProject(p.id);
    expect(list).toHaveLength(2);
    expect(list[0]!.translatedText).toBe('trad 0');
    db.segments.update(list[0]!.id, { translatedText: 'editado', reviewStatus: 'reviewed' });
    expect(db.segments.get(list[0]!.id)?.translatedText).toBe('editado');
  });

  it('lista por status para limpeza do histórico preserva os demais', () => {
    const db = createDatabase(':memory:');
    const done = db.projects.create(mkProject({ status: 'awaiting_review' }));
    const failed = db.projects.create(mkProject({ status: 'failed', fileHash: 'x' }));
    const ids = db.projects.list({ status: ['failed'] }).items.map((p) => p.id);
    expect(ids).toEqual([failed.id]);
    ids.forEach((id) => db.projects.delete(id));
    expect(db.projects.get(done.id)).not.toBeNull();
    expect(db.projects.list().total).toBe(1);
  });

  it('deleção do projeto remove segmentos e jobs (cascade)', () => {
    const db = createDatabase(':memory:');
    const p = db.projects.create(mkProject());
    db.jobs.create({ id: newId(), projectId: p.id, type: 'process', options: {} });
    db.segments.replaceForProject(p.id, [{
      id: newId(), idx: 0, startMs: 0, endMs: 1, sourceText: 'a', translatedText: '',
      speaker: null, confidence: 1, lowConfidence: false, reviewStatus: 'pending' as const,
    }]);
    db.projects.delete(p.id);
    expect(db.segments.listByProject(p.id)).toHaveLength(0);
    expect(db.jobs.activeForProject(p.id)).toBeNull();
  });
});
