import { openDatabase, type DB } from './db.js';
import {
  SqliteJobRepository, SqliteProjectRepository, SqliteSegmentRepository, SqliteSettingsRepository,
} from './sqlite.js';
import type { JobRepository, ProjectRepository, SegmentRepository, SettingsRepository } from './types.js';

export interface Repositories {
  projects: ProjectRepository;
  segments: SegmentRepository;
  jobs: JobRepository;
  settings: SettingsRepository;
}

export interface AppDatabase extends Repositories {
  db: DB;
  close(): void;
}

/** Adaptador de persistência. Para migrar para PostgreSQL, criar um novo createDatabase. */
export function createDatabase(file: string): AppDatabase {
  const db = openDatabase(file);
  return {
    db,
    projects: new SqliteProjectRepository(db),
    segments: new SqliteSegmentRepository(db),
    jobs: new SqliteJobRepository(db),
    settings: new SqliteSettingsRepository(db),
    close: () => db.close(),
  };
}
