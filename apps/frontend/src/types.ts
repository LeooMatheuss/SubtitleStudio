export type ProjectStatus =
  | 'imported' | 'queued' | 'preparing_audio' | 'transcribing' | 'translating'
  | 'syncing' | 'awaiting_review' | 'exporting' | 'completed' | 'failed' | 'cancelled';

export interface Project {
  id: string;
  name: string;
  originalFilename: string;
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
  subtitleStyle: SubtitleStyle;
  outputFolder: string | null;
  outputVideo: string | null;
  videoSavedAt: string | null;
  unsavedChanges: boolean;
  progress: number;
  error: string | null;
  processingStartedAt: string | null;
  processingFinishedAt: string | null;
  createdAt: string;
}

export interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  outline: boolean;
  outlineColor: string;
  shadow: boolean;
  background: boolean;
  bgOpacity: number;
  position: 'bottom' | 'top' | 'center';
}

export interface Segment {
  id: string;
  projectId: string;
  idx: number;
  startMs: number;
  endMs: number;
  sourceText: string;
  translatedText: string;
  confidence: number | null;
  lowConfidence: boolean;
  reviewStatus: 'pending' | 'reviewed';
}

export interface Job {
  id: string;
  projectId: string;
  type: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  attempts: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  project?: Project;
}

export interface ModelInfo {
  id: string;
  label: string;
  size_mb: number;
  description: string;
  installed: boolean;
  license?: string;
}

export interface DownloadState {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'failed';
  progress: number;
  error?: string;
}

export interface AppSettings {
  transcription: {
    model: string; language: string; device: string; computeType: string;
    threads: number; beamSize: number; vad: boolean; conditionOnPreviousText: boolean;
  };
  translation: { targetLanguage: string; provider: string; ollamaModel: string };
  subtitles: {
    maxLines: number; maxCharsPerLine: number; minDurationMs: number;
    maxDurationMs: number; gapMs: number; maxCps: number;
  };
  performance: { concurrency: number; pauseOnLowMemoryMb: number };
  general: { autoCleanupAudio: boolean };
}

export interface LanguageOption { code: string; label: string }

export interface SystemInfo {
  version: string;
  ffmpeg: string | null;
  ollamaUrl: string;
  worker: {
    cpu?: { model?: string; logical_cores?: number };
    memory?: { total_bytes?: number; available_bytes?: number };
    recommended_model?: string;
    gpu?: { cuda_devices?: number };
    packages?: Record<string, string | null>;
    models?: { whisper: ModelInfo[]; translation: ModelInfo[] };
  } | null;
  workerError: string | null;
  disk: { free: number; total: number } | null;
}
