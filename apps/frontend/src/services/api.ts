import type { AppSettings, DownloadState, Job, LanguageOption, ModelInfo, Project, Segment, SystemInfo } from '../types';

/** Disparado quando a sessão expira ou falta login; o AuthGate volta para a tela de login. */
export const UNAUTHORIZED_EVENT = 'ss:unauthorized';
const notifyUnauthorized = () => window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (res.status === 401 && !path.startsWith('/api/auth/')) notifyUnauthorized();
  if (!res.ok) {
    let code = 'error';
    let message = `Erro ${res.status}`;
    try {
      const body = await res.json();
      code = body.error ?? code;
      message = body.message ?? message;
    } catch { /* ignore */ }
    throw new ApiError(code, message, res.status);
  }
  return res.json() as Promise<T>;
}

export interface TranslationStatus {
  provider: 'nllb' | 'ollama';
  allowNonCommercialModels: boolean;
  ollama: { url: string; model: string; reachable: boolean; models: string[]; modelInstalled: boolean };
}

export interface UploadResult {
  filename: string;
  ok: boolean;
  projectId?: string;
  error?: string;
  duplicateOf?: string | null;
}

export const api = {
  health: () => req<{ ok: boolean }>('/api/health'),

  authStatus: () => req<{ enabled: boolean; authenticated: boolean }>('/api/auth/status'),
  login: (password: string) =>
    req<{ ok: boolean }>('/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }),
    }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  uploadFiles(files: File[], onProgress?: (pct: number) => void): Promise<{ results: UploadResult[] }> {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      for (const f of files) form.append('files', f, f.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/uploads');
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) onProgress?.(e.loaded / e.total);
      });
      xhr.addEventListener('load', () => {
        if (xhr.status === 401) notifyUnauthorized();
        if (xhr.status >= 400) {
          try {
            const body = JSON.parse(xhr.responseText);
            reject(new ApiError(body.error ?? 'error', body.message ?? 'Falha no upload', xhr.status));
          } catch {
            reject(new ApiError('error', `Erro ${xhr.status}`, xhr.status));
          }
        } else {
          resolve(JSON.parse(xhr.responseText));
        }
      });
      xhr.addEventListener('error', () => reject(new ApiError('network', 'Falha de rede', 0)));
      xhr.send(form);
    });
  },

  listProjects: (params: Record<string, string> = {}) =>
    req<{ items: Project[]; total: number }>(`/api/projects?${new URLSearchParams(params)}`),

  getProject: (id: string) =>
    req<{
      project: Project; segments: Segment[]; subtitleFiles: string[]; activeJob: Job | null;
      outputPath: string | null; outputRoot: string; savedVideoExists: boolean;
    }>(`/api/projects/${id}`),

  videos: () =>
    req<{ processing: Project[]; ready: { project: Project; videoSizeBytes: number }[]; outputRoot: string }>('/api/videos'),
  videoUrl: (id: string) => `/api/projects/${id}/video`,

  saveVideo: (id: string) => req<{ job: Job }>(`/api/projects/${id}/save`, { method: 'POST' }),

  openFolder: (id: string) => req<{ ok: boolean; path: string }>(`/api/projects/${id}/open-folder`, { method: 'POST' }),

  deleteProject: (id: string) => req(`/api/projects/${id}`, { method: 'DELETE' }),

  deleteProjects: (body: { ids?: string[]; status?: string[] }) =>
    req<{ deleted: number; skipped: string[] }>('/api/projects', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  processProject: (id: string, options: Record<string, string>) =>
    req<{ job: Job }>(`/api/projects/${id}/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    }),

  cancelProject: (id: string) => req(`/api/projects/${id}/cancel`, { method: 'POST' }),

  patchSegment: (id: string, patch: Partial<Pick<Segment, 'translatedText' | 'sourceText' | 'startMs' | 'endMs' | 'reviewStatus'>>) =>
    req<{ segment: Segment }>(`/api/segments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  batchSegments: (projectId: string, body: Record<string, unknown>) =>
    req<{ changed: number; segments: Segment[] }>(`/api/projects/${projectId}/segments/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  updateStyle: (projectId: string, patch: Record<string, unknown>) =>
    req<{ subtitleStyle: import('../types').SubtitleStyle }>(`/api/projects/${projectId}/style`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  queue: () => req<{ paused: boolean; running: number; lowMemory: boolean; jobs: Job[] }>('/api/queue'),
  pauseQueue: () => req('/api/queue/pause', { method: 'POST' }),
  resumeQueue: () => req('/api/queue/resume', { method: 'POST' }),

  settings: () =>
    req<{ settings: AppSettings; languages: LanguageOption[]; capabilities?: { allowNonCommercialModels: boolean } }>('/api/settings'),
  translationStatus: () => req<TranslationStatus>('/api/translation/status'),
  updateSettings: (patch: Partial<AppSettings>) =>
    req<{ settings: AppSettings }>('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  models: () => req<{ whisper: ModelInfo[]; translation: ModelInfo[]; downloads: DownloadState[]; workerError?: string }>('/api/models'),
  downloadModel: (kind: 'whisper' | 'translation', id: string) =>
    req('/api/models/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, id }),
    }),

  systemInfo: () => req<SystemInfo>('/api/system/info'),
};


