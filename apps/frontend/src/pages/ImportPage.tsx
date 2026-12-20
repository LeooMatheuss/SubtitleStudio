import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Film, Music, Play, Trash2, Upload } from 'lucide-react';
import { api, type UploadResult } from '../services/api';
import { usePoll, formatBytes } from '../hooks';
import { TranslatorNotice, TranslatorOptions } from '../components/TranslatorOptions';
import { Dropzone } from '../components/Dropzone';
import { ProgressBar } from '../components/ProgressBar';
import type { LanguageOption } from '../types';

interface StagedFile {
  file: File;
  duration: number | null;
  resolution: string | null;
  hasAudio: boolean | null;
}

function probeClientSide(file: File): Promise<Pick<StagedFile, 'duration' | 'resolution' | 'hasAudio'>> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(file.name);
    const el = document.createElement(isAudio ? 'audio' : 'video') as HTMLVideoElement;
    el.preload = 'metadata';
    el.muted = true;
    const done = (meta: Partial<Pick<StagedFile, 'duration' | 'resolution' | 'hasAudio'>>) => {
      URL.revokeObjectURL(url);
      resolve({ duration: null, resolution: null, hasAudio: null, ...meta });
    };
    el.addEventListener('loadedmetadata', () => done({
      duration: el.duration,
      resolution: isAudio ? null : `${el.videoWidth}×${el.videoHeight}`,
      hasAudio: true,
    }), { once: true });
    el.addEventListener('error', () => done({}), { once: true });
    el.src = url;
  });
}

const DEFAULT_LANGUAGES: LanguageOption[] = [{ code: 'auto', label: 'Detectar automaticamente' }];

export function ImportPage() {
  const navigate = useNavigate();
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [results, setResults] = useState<UploadResult[] | null>(null);
  // Escolhas do usuário; vazio = usar o padrão das configurações.
  const [choices, setChoices] = useState({ sourceLanguage: '', model: '', provider: '' });
  const [modelChoices, setModelChoices] = useState<{ id: string; label: string; installed: boolean }[]>([]);

  const { data: settingsData } = usePoll(() => api.settings(), 60000);
  const { data: translator } = usePoll(() => api.translationStatus(), 30000);
  const allowNonCommercial = settingsData?.capabilities?.allowNonCommercialModels ?? true;
  usePoll(() => api.models(), 60000, !modelChoices.length);
  const languages = settingsData?.languages ?? DEFAULT_LANGUAGES;
  const defaults = settingsData?.settings;
  const options = {
    sourceLanguage: choices.sourceLanguage || defaults?.transcription.language || '',
    model: choices.model || defaults?.transcription.model || '',
    provider: choices.provider || defaults?.translation.provider || '',
  };
  const setOptions = (next: typeof options) => setChoices(next);
  useEffect(() => {
    api.models().then((m) => setModelChoices(m.whisper.map((w) => ({ id: w.id, label: w.label, installed: w.installed })))).catch(() => {});
  }, []);

  const addFiles = useCallback(async (files: File[]) => {
    const next = await Promise.all(files.map(async (file) => ({ file, ...(await probeClientSide(file)) })));
    setStaged((s) => [...s, ...next]);
    setResults(null);
  }, []);

  const submit = async (andProcess: boolean) => {
    if (!staged.length || uploading) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      const { results: res } = await api.uploadFiles(staged.map((s) => s.file), setUploadProgress);
      setResults(res);
      if (andProcess) {
        for (const r of res) {
          if (r.ok && r.projectId) {
            await api.processProject(r.projectId, {
              ...(options.sourceLanguage ? { sourceLanguage: options.sourceLanguage } : {}),
              ...(options.model ? { model: options.model } : {}),
              ...(options.provider ? { provider: options.provider } : {}),
            });
          }
        }
        navigate('/fila');
      }
      setStaged([]);
    } catch (err) {
      setResults([{ filename: '-', ok: false, error: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-zinc-100">Novo projeto</h1>
        <p className="text-sm text-zinc-500">Importe vídeos e áudios para transcrever e traduzir</p>
      </div>

      <Dropzone onFiles={addFiles} disabled={uploading} />

      {staged.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-zinc-300">{staged.length} arquivo(s) na fila de importação</h2>
            <button onClick={() => setStaged([])} className="text-xs text-zinc-500 hover:text-red-300">Limpar tudo</button>
          </div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {staged.map((s, i) => (
              <div key={i} className="flex items-center gap-3 rounded-lg border border-line-soft bg-surface-1 px-3 py-2">
                {/\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(s.file.name)
                  ? <Music size={16} className="shrink-0 text-zinc-500" />
                  : <Film size={16} className="shrink-0 text-zinc-500" />}
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">{s.file.name}</span>
                <span className="text-[11px] text-zinc-500">
                  {s.resolution && `${s.resolution} · `}{formatBytes(s.file.size)}
                </span>
                <button
                  onClick={() => setStaged((arr) => arr.filter((_, j) => j !== i))}
                  className="text-zinc-600 hover:text-red-400"
                  title="Remover"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="grid gap-3 rounded-xl border border-line-soft bg-surface-1 p-4 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-500">Idioma do áudio</span>
              <select
                value={options.sourceLanguage}
                onChange={(e) => setOptions({ ...options, sourceLanguage: e.target.value })}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-200"
              >
                {languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-500">Modelo de transcrição</span>
              <select
                value={options.model}
                onChange={(e) => setOptions({ ...options, model: e.target.value })}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-200"
              >
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}{m.installed ? '' : ' (não instalado)'}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-500">Motor de tradução</span>
              <select
                value={options.provider}
                onChange={(e) => setOptions({ ...options, provider: e.target.value })}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-200"
              >
                <TranslatorOptions allowNonCommercial={allowNonCommercial} />
              </select>
            </label>
            <p className="text-xs text-zinc-500 sm:col-span-3">Destino: <b className="text-zinc-300">Português (Brasil)</b></p>
            <div className="sm:col-span-3"><TranslatorNotice status={translator} provider={options.provider} /></div>
          </div>

          {uploading && <ProgressBar value={uploadProgress} />}

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => void submit(true)}
              disabled={uploading}
              className="flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent/90 disabled:opacity-50"
            >
              <Play size={16} /> Importar e processar
            </button>
            <button
              onClick={() => void submit(false)}
              disabled={uploading}
              className="flex items-center gap-2 rounded-lg border border-line px-5 py-2.5 text-sm font-medium text-zinc-300 hover:bg-surface-2 disabled:opacity-50"
            >
              <Upload size={16} /> Apenas importar
            </button>
          </div>
        </section>
      )}

      {results && (
        <section className="space-y-1.5">
          {results.map((r, i) => (
            <div key={i} className={`rounded-lg border px-3 py-2 text-sm ${r.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>
              {r.filename} — {r.ok ? (r.duplicateOf ? 'importado (duplicado de outro projeto)' : 'importado') : r.error}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
