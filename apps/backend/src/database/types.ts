export const PROJECT_STATUSES = [
  'imported',
  'queued',
  'preparing_audio',
  'transcribing',
  'translating',
  'syncing',
  'awaiting_review',
  'exporting',
  'completed',
  'failed',
  'cancelled',
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const ACTIVE_STATUSES: ProjectStatus[] = ['preparing_audio', 'transcribing', 'translating', 'syncing', 'exporting'];

export interface Project {
  id: string;
  name: string;
  originalFilename: string;
  storedFilename: string;
  fileHash: string;
  duplicateOf: string | null;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  container: string | null;
  sourceLanguage: string;
  detectedLanguage: string | null;
  languageProbability: number | null;
  targetLanguage: string;
  transcriptionModel: string | null;
  translationProvider: string | null;
  status: ProjectStatus;
  stageMessage: string | null;
  progress: number;
  error: string | null;
  subtitleStyle: SubtitleStyle;
  /** Nome da subpasta em "Meus Projetos" (estável, definido no 1º salvamento). */
  outputFolder: string | null;
  /** Nome do vídeo legendado dentro da subpasta. */
  outputVideo: string | null;
  videoSavedAt: string | null;
  /** Há edições (texto/tempo/estilo) ainda não gravadas no vídeo salvo. */
  unsavedChanges: boolean;
  processingStartedAt: string | null;
  processingFinishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Estilo visual das legendas (preview no editor e, futuramente, burn-in). */
export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number; // px relativos à altura de referência 1080p
  color: string;
  bold: boolean;
  outline: boolean;
  outlineColor: string;
  shadow: boolean;
  background: boolean;
  bgOpacity: number; // 0-1
  position: 'bottom' | 'top' | 'center';
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  fontFamily: 'Inter',
  fontSize: 48,
  color: '#ffffff',
  bold: false,
  outline: true,
  outlineColor: '#000000',
  shadow: true,
  background: false,
  bgOpacity: 0.6,
  position: 'bottom',
};

export type ReviewStatus = 'pending' | 'reviewed';

export interface Segment {
  id: string;
  projectId: string;
  idx: number;
  startMs: number;
  endMs: number;
  sourceText: string;
  translatedText: string;
  speaker: string | null;
  confidence: number | null;
  lowConfidence: boolean;
  reviewStatus: ReviewStatus;
}

export interface SegmentBatchResult {
  segments: Segment[];
  changed: number;
}

export interface SegmentRepositoryBatch {
  batch(
    projectId: string,
    action: 'split' | 'merge' | 'delete' | 'insert' | 'shift' | 'replace',
    params: Record<string, unknown>,
  ): SegmentBatchResult;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type JobType = 'process' | 'export';

export interface Job {
  id: string;
  projectId: string;
  type: JobType;
  status: JobStatus;
  options: Record<string, unknown>;
  attempts: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ProjectFilter {
  search?: string;
  status?: ProjectStatus[];
  language?: string;
  limit?: number;
  offset?: number;
  sort?: 'created_desc' | 'created_asc' | 'name' | 'duration';
}

/** Campos de saída são opcionais na criação (preenchidos no primeiro salvamento). */
export type ProjectCreate = Omit<Project, 'createdAt' | 'updatedAt' | 'outputFolder' | 'outputVideo' | 'videoSavedAt' | 'unsavedChanges'>
  & Partial<Pick<Project, 'outputFolder' | 'outputVideo' | 'videoSavedAt' | 'unsavedChanges'>>;

/** Contratos de persistência: permitem trocar SQLite por PostgreSQL futuramente. */
export interface ProjectRepository {
  create(p: ProjectCreate): Project;
  get(id: string): Project | null;
  list(filter?: ProjectFilter): { items: Project[]; total: number };
  update(id: string, patch: Partial<Omit<Project, 'id' | 'createdAt'>>): Project;
  delete(id: string): void;
  findByHash(hash: string): Project | null;
  countByStatus(): Record<string, number>;
}

export interface SegmentRepository {
  listByProject(projectId: string): Segment[];
  replaceForProject(projectId: string, segments: Omit<Segment, 'projectId'>[]): void;
  update(id: string, patch: Partial<Pick<Segment, 'startMs' | 'endMs' | 'sourceText' | 'translatedText' | 'reviewStatus'>>): Segment;
  get(id: string): Segment | null;
}

export interface JobRepository {
  create(job: Pick<Job, 'id' | 'projectId' | 'type' | 'options'>): Job;
  get(id: string): Job | null;
  nextQueued(): Job | null;
  activeForProject(projectId: string): Job | null;
  lastFinished(projectId: string, type: JobType): Job | null;
  update(id: string, patch: Partial<Omit<Job, 'id' | 'projectId' | 'createdAt'>>): Job;
  listByStatus(statuses: JobStatus[]): Job[];
  requeueInterrupted(): number;
}

export interface SettingsRepository {
  get<T>(key: string): T | null;
  set<T>(key: string, value: T): void;
}
