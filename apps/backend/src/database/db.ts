import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type DB = Database.Database;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    file_hash TEXT NOT NULL,
    duplicate_of TEXT,
    size_bytes INTEGER NOT NULL,
    duration_sec REAL,
    width INTEGER,
    height INTEGER,
    has_video INTEGER NOT NULL DEFAULT 0,
    has_audio INTEGER NOT NULL DEFAULT 0,
    container TEXT,
    source_language TEXT NOT NULL DEFAULT 'auto',
    detected_language TEXT,
    language_probability REAL,
    target_language TEXT NOT NULL DEFAULT 'pt-BR',
    transcription_model TEXT,
    translation_provider TEXT,
    status TEXT NOT NULL,
    stage_message TEXT,
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    processing_started_at TEXT,
    processing_finished_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_projects_status ON projects(status);
  CREATE INDEX idx_projects_hash ON projects(file_hash);

  CREATE TABLE segments (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL,
    source_text TEXT NOT NULL,
    translated_text TEXT NOT NULL DEFAULT '',
    speaker TEXT,
    confidence REAL,
    low_confidence INTEGER NOT NULL DEFAULT 0,
    review_status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX idx_segments_project ON segments(project_id, idx);

  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    options TEXT NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX idx_jobs_status ON jobs(status, created_at);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE projects ADD COLUMN subtitle_style TEXT NOT NULL DEFAULT '{}';
  `,
  `
  ALTER TABLE projects ADD COLUMN output_folder TEXT;
  ALTER TABLE projects ADD COLUMN output_video TEXT;
  ALTER TABLE projects ADD COLUMN video_saved_at TEXT;
  ALTER TABLE projects ADD COLUMN unsaved_changes INTEGER NOT NULL DEFAULT 0;
  `,
];

export function openDatabase(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db: DB) {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
