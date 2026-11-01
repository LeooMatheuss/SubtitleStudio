import type { DB } from './db.js';
import {
  DEFAULT_SUBTITLE_STYLE,
  type Job, type JobRepository, type JobStatus, type Project, type ProjectFilter,
  type ProjectRepository, type ProjectCreate, type Segment, type SegmentRepository, type SettingsRepository,
} from './types.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const now = () => new Date().toISOString();

const COL: Record<string, string> = {
  name: 'name', originalFilename: 'original_filename', storedFilename: 'stored_filename',
  fileHash: 'file_hash', duplicateOf: 'duplicate_of', sizeBytes: 'size_bytes',
  durationSec: 'duration_sec', width: 'width', height: 'height', hasVideo: 'has_video',
  hasAudio: 'has_audio', container: 'container', sourceLanguage: 'source_language',
  detectedLanguage: 'detected_language', languageProbability: 'language_probability',
  targetLanguage: 'target_language', transcriptionModel: 'transcription_model',
  translationProvider: 'translation_provider', status: 'status', stageMessage: 'stage_message',
  progress: 'progress', error: 'error', subtitleStyle: 'subtitle_style',
  outputFolder: 'output_folder', outputVideo: 'output_video', videoSavedAt: 'video_saved_at',
  unsavedChanges: 'unsaved_changes',
  processingStartedAt: 'processing_started_at',
  processingFinishedAt: 'processing_finished_at', updatedAt: 'updated_at',
};

function toProject(r: any): Project {
  return {
    id: r.id, name: r.name, originalFilename: r.original_filename, storedFilename: r.stored_filename,
    fileHash: r.file_hash, duplicateOf: r.duplicate_of ?? null, sizeBytes: r.size_bytes,
    durationSec: r.duration_sec, width: r.width, height: r.height,
    hasVideo: !!r.has_video, hasAudio: !!r.has_audio, container: r.container,
    sourceLanguage: r.source_language, detectedLanguage: r.detected_language,
    languageProbability: r.language_probability, targetLanguage: r.target_language,
    transcriptionModel: r.transcription_model, translationProvider: r.translation_provider,
    status: r.status, stageMessage: r.stage_message, progress: r.progress, error: r.error,
    subtitleStyle: safeParseStyle(r.subtitle_style),
    outputFolder: r.output_folder ?? null, outputVideo: r.output_video ?? null,
    videoSavedAt: r.video_saved_at ?? null, unsavedChanges: !!r.unsaved_changes,
    processingStartedAt: r.processing_started_at, processingFinishedAt: r.processing_finished_at,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function safeParseStyle(raw: string | null): import('./types.js').SubtitleStyle {
  try {
    return { ...DEFAULT_SUBTITLE_STYLE, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
}

function toSegment(r: any): Segment {
  return {
    id: r.id, projectId: r.project_id, idx: r.idx, startMs: r.start_ms, endMs: r.end_ms,
    sourceText: r.source_text, translatedText: r.translated_text, speaker: r.speaker,
    confidence: r.confidence, lowConfidence: !!r.low_confidence, reviewStatus: r.review_status,
  };
}

function toJob(r: any): Job {
  return {
    id: r.id, projectId: r.project_id, type: r.type, status: r.status,
    options: JSON.parse(r.options ?? '{}'), attempts: r.attempts, error: r.error,
    createdAt: r.created_at, startedAt: r.started_at, finishedAt: r.finished_at,
  };
}

export class SqliteProjectRepository implements ProjectRepository {
  constructor(private readonly db: DB) {}

  create(input: ProjectCreate): Project {
    const p: Omit<Project, 'createdAt' | 'updatedAt'> = {
      outputFolder: null, outputVideo: null, videoSavedAt: null, unsavedChanges: false, ...input,
    };
    const ts = now();
    this.db.prepare(`INSERT INTO projects (
      id,name,original_filename,stored_filename,file_hash,duplicate_of,size_bytes,duration_sec,width,height,
      has_video,has_audio,container,source_language,detected_language,language_probability,target_language,
      transcription_model,translation_provider,status,stage_message,progress,error,subtitle_style,
      processing_started_at,processing_finished_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      p.id, p.name, p.originalFilename, p.storedFilename, p.fileHash, p.duplicateOf, p.sizeBytes,
      p.durationSec, p.width, p.height, p.hasVideo ? 1 : 0, p.hasAudio ? 1 : 0, p.container,
      p.sourceLanguage, p.detectedLanguage, p.languageProbability, p.targetLanguage,
      p.transcriptionModel, p.translationProvider, p.status, p.stageMessage, p.progress, p.error,
      JSON.stringify(p.subtitleStyle ?? {}),
      p.processingStartedAt, p.processingFinishedAt, ts, ts);
    return { ...p, createdAt: ts, updatedAt: ts };
  }

  get(id: string): Project | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    return row ? toProject(row) : null;
  }

  findByHash(hash: string): Project | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE file_hash = ? ORDER BY created_at LIMIT 1').get(hash);
    return row ? toProject(row) : null;
  }

  list(filter: ProjectFilter = {}): { items: Project[]; total: number } {
    const where: string[] = [];
    const args: unknown[] = [];
    if (filter.search) {
      where.push('(name LIKE ? OR original_filename LIKE ?)');
      args.push(`%${filter.search}%`, `%${filter.search}%`);
    }
    if (filter.status?.length) {
      where.push(`status IN (${filter.status.map(() => '?').join(',')})`);
      args.push(...filter.status);
    }
    if (filter.language) {
      where.push('(detected_language = ? OR source_language = ?)');
      args.push(filter.language, filter.language);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sortMap: Record<string, string> = {
      created_desc: 'created_at DESC', created_asc: 'created_at ASC',
      name: 'name COLLATE NOCASE ASC', duration: 'duration_sec DESC',
    };
    const order = sortMap[filter.sort ?? 'created_desc']!;
    const total = (this.db.prepare(`SELECT COUNT(*) c FROM projects ${clause}`).get(...args) as any).c as number;
    const rows = this.db
      .prepare(`SELECT * FROM projects ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...args, filter.limit ?? 100, filter.offset ?? 0);
    return { items: rows.map(toProject), total };
  }

  update(id: string, patch: Partial<Omit<Project, 'id' | 'createdAt'>>): Project {
    const keys = Object.keys(patch).filter((k) => COL[k]);
    if (keys.length) {
      const sets = keys.map((k) => `${COL[k]} = ?`).join(', ');
      const values = keys.map((k) => {
        const v = (patch as any)[k];
        if (k === 'subtitleStyle') return JSON.stringify(v ?? {});
        return typeof v === 'boolean' ? (v ? 1 : 0) : v;
      });
      this.db.prepare(`UPDATE projects SET ${sets}, updated_at = ? WHERE id = ?`).run(...values, now(), id);
    }
    const p = this.get(id);
    if (!p) throw new Error('projeto não encontrado após update');
    return p;
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }

  countByStatus(): Record<string, number> {
    const rows = this.db.prepare('SELECT status, COUNT(*) c FROM projects GROUP BY status').all() as any[];
    return Object.fromEntries(rows.map((r) => [r.status, r.c]));
  }
}

export class SqliteSegmentRepository implements SegmentRepository {
  constructor(private readonly db: DB) {}

  listByProject(projectId: string): Segment[] {
    const rows = this.db.prepare('SELECT * FROM segments WHERE project_id = ? ORDER BY idx').all(projectId);
    return rows.map(toSegment);
  }

  replaceForProject(projectId: string, segments: Omit<Segment, 'projectId'>[]): void {
    const del = this.db.prepare('DELETE FROM segments WHERE project_id = ?');
    const ins = this.db.prepare(`INSERT INTO segments
      (id, project_id, idx, start_ms, end_ms, source_text, translated_text, speaker, confidence, low_confidence, review_status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    this.db.transaction(() => {
      del.run(projectId);
      for (const s of segments) {
        ins.run(s.id, projectId, s.idx, s.startMs, s.endMs, s.sourceText, s.translatedText,
          s.speaker, s.confidence, s.lowConfidence ? 1 : 0, s.reviewStatus);
      }
    })();
  }

  get(id: string): Segment | null {
    const row = this.db.prepare('SELECT * FROM segments WHERE id = ?').get(id);
    return row ? toSegment(row) : null;
  }

  update(id: string, patch: Partial<Pick<Segment, 'startMs' | 'endMs' | 'sourceText' | 'translatedText' | 'reviewStatus'>>): Segment {
    const colMap: Record<string, string> = {
      startMs: 'start_ms', endMs: 'end_ms', sourceText: 'source_text',
      translatedText: 'translated_text', reviewStatus: 'review_status',
    };
    const keys = Object.keys(patch).filter((k) => colMap[k]);
    if (keys.length) {
      const sets = keys.map((k) => `${colMap[k]} = ?`).join(', ');
      this.db.prepare(`UPDATE segments SET ${sets} WHERE id = ?`).run(...keys.map((k) => (patch as any)[k]), id);
    }
    const s = this.get(id);
    if (!s) throw new Error('segmento não encontrado após update');
    return s;
  }
}

export class SqliteJobRepository implements JobRepository {
  constructor(private readonly db: DB) {}

  create(job: Pick<Job, 'id' | 'projectId' | 'type' | 'options'>): Job {
    const ts = now();
    this.db.prepare('INSERT INTO jobs (id, project_id, type, status, options, created_at) VALUES (?,?,?,?,?,?)')
      .run(job.id, job.projectId, job.type, 'queued', JSON.stringify(job.options ?? {}), ts);
    return this.get(job.id)!;
  }

  get(id: string): Job | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
    return row ? toJob(row) : null;
  }

  nextQueued(): Job | null {
    const row = this.db.prepare(`SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1`).get();
    return row ? toJob(row) : null;
  }

  activeForProject(projectId: string): Job | null {
    const row = this.db.prepare(`SELECT * FROM jobs WHERE project_id = ? AND status IN ('queued','running')`).get(projectId);
    return row ? toJob(row) : null;
  }

  lastFinished(projectId: string, type: Job['type']): Job | null {
    const row = this.db.prepare(
      `SELECT * FROM jobs WHERE project_id = ? AND type = ? AND status IN ('completed','failed','cancelled') ORDER BY finished_at DESC LIMIT 1`,
    ).get(projectId, type);
    return row ? toJob(row) : null;
  }

  update(id: string, patch: Partial<Omit<Job, 'id' | 'projectId' | 'createdAt'>>): Job {
    const colMap: Record<string, string> = {
      type: 'type', status: 'status', options: 'options', attempts: 'attempts',
      error: 'error', startedAt: 'started_at', finishedAt: 'finished_at',
    };
    const keys = Object.keys(patch).filter((k) => colMap[k]);
    if (keys.length) {
      const sets = keys.map((k) => `${colMap[k]} = ?`).join(', ');
      const values = keys.map((k) => (k === 'options' ? JSON.stringify((patch as any)[k]) : (patch as any)[k]));
      this.db.prepare(`UPDATE jobs SET ${sets} WHERE id = ?`).run(...values, id);
    }
    const j = this.get(id);
    if (!j) throw new Error('job não encontrado após update');
    return j;
  }

  listByStatus(statuses: JobStatus[]): Job[] {
    const rows = this.db
      .prepare(`SELECT * FROM jobs WHERE status IN (${statuses.map(() => '?').join(',')}) ORDER BY created_at`)
      .all(...statuses);
    return rows.map(toJob);
  }

  /** Reenfileira jobs que ficaram 'running' por fechamento inesperado. Retorna quantos foram recuperados. */
  requeueInterrupted(): number {
    const r = this.db.prepare(`UPDATE jobs SET status = 'queued', started_at = NULL WHERE status = 'running'`).run();
    return r.changes;
  }
}

export class SqliteSettingsRepository implements SettingsRepository {
  constructor(private readonly db: DB) {}

  get<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as any;
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  set<T>(key: string, value: T): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }
}
