import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { api } from '../services/api';
import { usePoll, formatBytes } from '../hooks';
import { TranslatorNotice, TranslatorOptions } from '../components/TranslatorOptions';
import type { AppSettings, LanguageOption, SystemInfo } from '../types';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

const input = 'w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-200';
const select = input;

function NumberField({ value, onChange, min, max }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <input
      type="number" value={value} min={min} max={max}
      onChange={(e) => onChange(Number(e.target.value))}
      className={input}
    />
  );
}

export function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [saved, setSaved] = useState(false);
  const [allowNonCommercial, setAllowNonCommercial] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { data: sys } = usePoll<SystemInfo>(() => api.systemInfo(), 10000);
  const { data: translator, refresh: refreshTranslator } = usePoll(() => api.translationStatus(), 15000);

  useEffect(() => {
    api.settings().then(({ settings: s, languages: l, capabilities }) => {
      setSettings(s);
      setLanguages(l);
      setAllowNonCommercial(capabilities?.allowNonCommercialModels ?? true);
    }).catch(() => {});
  }, []);

  const patch = (section: keyof AppSettings, key: string, value: unknown) => {
    setSettings((s) => s && ({ ...s, [section]: { ...s[section], [key]: value } }));
    setSaved(false);
  };

  const save = async () => {
    if (!settings) return;
    setSaveError(null);
    let next: AppSettings;
    try {
      ({ settings: next } = await api.updateSettings(settings));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      return;
    }
    setSettings(next);
    void refreshTranslator();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  if (!settings) return <p className="text-zinc-500">Carregando…</p>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-100">Configurações</h1>
          <p className="text-sm text-zinc-500">Preferências de transcrição, tradução e legendas</p>
        </div>
        <button
          onClick={() => void save()}
          className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90"
        >
          {saved ? <><Check size={15} /> Salvo</> : 'Salvar'}
        </button>
      </div>
      {saveError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-400">{saveError}</p>}

      <section className="grid gap-4 rounded-xl border border-line-soft bg-surface-1 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="text-sm font-medium text-zinc-300 sm:col-span-2 lg:col-span-3">Transcrição</h2>
        <Field label="Modelo padrão">
          <select className={select} value={settings.transcription.model}
            onChange={(e) => patch('transcription', 'model', e.target.value)}>
            {['tiny', 'base', 'small', 'medium', 'large-v3'].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Idioma de origem padrão">
          <select className={select} value={settings.transcription.language}
            onChange={(e) => patch('transcription', 'language', e.target.value)}>
            {languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </Field>
        <Field label="Dispositivo">
          <select className={select} value={settings.transcription.device}
            onChange={(e) => patch('transcription', 'device', e.target.value)}>
            <option value="auto">Automático</option>
            <option value="cpu">CPU</option>
            <option value="cuda">GPU (CUDA)</option>
          </select>
        </Field>
        <Field label="Precisão">
          <select className={select} value={settings.transcription.computeType}
            onChange={(e) => patch('transcription', 'computeType', e.target.value)}>
            <option value="auto">Automática (INT8 na CPU)</option>
            <option value="int8">INT8</option>
            <option value="int8_float16">INT8 + FP16</option>
            <option value="float16">FP16</option>
          </select>
        </Field>
        <Field label="Threads de CPU (0 = automático)">
          <NumberField value={settings.transcription.threads} min={0} max={64}
            onChange={(v) => patch('transcription', 'threads', v)} />
        </Field>
        <Field label="Beam size">
          <NumberField value={settings.transcription.beamSize} min={1} max={10}
            onChange={(v) => patch('transcription', 'beamSize', v)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={settings.transcription.vad}
            onChange={(e) => patch('transcription', 'vad', e.target.checked)} className="accent-accent" />
          Detecção de voz (VAD) — ignora silêncio
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={settings.transcription.conditionOnPreviousText}
            onChange={(e) => patch('transcription', 'conditionOnPreviousText', e.target.checked)} className="accent-accent" />
          Usar o texto anterior como contexto (desative se houver repetições)
        </label>
      </section>

      <section className="grid gap-4 rounded-xl border border-line-soft bg-surface-1 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="text-sm font-medium text-zinc-300 sm:col-span-2 lg:col-span-3">Tradução</h2>
        <Field label="Idioma de destino">
          <select className={select} value={settings.translation.targetLanguage}
            onChange={(e) => patch('translation', 'targetLanguage', e.target.value)}>
            <option value="pt-BR">Português (Brasil)</option>
            <option value="en">Inglês</option>
            <option value="es">Espanhol</option>
          </select>
        </Field>
        <Field label="Motor de tradução">
          <select className={select} value={settings.translation.provider}
            onChange={(e) => patch('translation', 'provider', e.target.value)}>
            <TranslatorOptions allowNonCommercial={allowNonCommercial} />
          </select>
        </Field>
        <Field label="Modelo Ollama">
          <input className={input} value={settings.translation.ollamaModel}
            onChange={(e) => patch('translation', 'ollamaModel', e.target.value)} />
        </Field>
        <p className="text-[11px] text-zinc-500 sm:col-span-2 lg:col-span-3">
          Recomendado: <code>qwen2.5:7b</code> (Apache 2.0, ~4,7 GB). Atenção: o <code>qwen2.5:3b</code> tem licença
          só para pesquisa/não comercial — confira a licença de qualquer modelo antes de oferecer o serviço.
        </p>
        <div className="sm:col-span-2 lg:col-span-3">
          <TranslatorNotice status={translator} provider={settings.translation.provider} />
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-line-soft bg-surface-1 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="text-sm font-medium text-zinc-300 sm:col-span-2 lg:col-span-3">Legendas</h2>
        <Field label="Máx. linhas por legenda">
          <NumberField value={settings.subtitles.maxLines} min={1} max={4}
            onChange={(v) => patch('subtitles', 'maxLines', v)} />
        </Field>
        <Field label="Máx. caracteres por linha">
          <NumberField value={settings.subtitles.maxCharsPerLine} min={10} max={80}
            onChange={(v) => patch('subtitles', 'maxCharsPerLine', v)} />
        </Field>
        <Field label="Velocidade máx. de leitura (CPS)">
          <NumberField value={settings.subtitles.maxCps} min={5} max={60}
            onChange={(v) => patch('subtitles', 'maxCps', v)} />
        </Field>
        <Field label="Duração mínima (ms)">
          <NumberField value={settings.subtitles.minDurationMs} min={100} max={5000}
            onChange={(v) => patch('subtitles', 'minDurationMs', v)} />
        </Field>
        <Field label="Duração máxima (ms)">
          <NumberField value={settings.subtitles.maxDurationMs} min={500} max={20000}
            onChange={(v) => patch('subtitles', 'maxDurationMs', v)} />
        </Field>
        <Field label="Intervalo entre legendas (ms)">
          <NumberField value={settings.subtitles.gapMs} min={0} max={1000}
            onChange={(v) => patch('subtitles', 'gapMs', v)} />
        </Field>
      </section>

      <section className="grid gap-4 rounded-xl border border-line-soft bg-surface-1 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="text-sm font-medium text-zinc-300 sm:col-span-2 lg:col-span-3">Desempenho e geral</h2>
        <Field label="Processamentos simultâneos">
          <NumberField value={settings.performance.concurrency} min={1} max={4}
            onChange={(v) => patch('performance', 'concurrency', v)} />
        </Field>
        <Field label="Não iniciar novos vídeos com memória livre abaixo de (MB)">
          <NumberField value={settings.performance.pauseOnLowMemoryMb} min={256} max={65536}
            onChange={(v) => patch('performance', 'pauseOnLowMemoryMb', v)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={settings.general.autoCleanupAudio}
            onChange={(e) => patch('general', 'autoCleanupAudio', e.target.checked)} className="accent-accent" />
          Apagar áudio extraído após processar
        </label>
      </section>

      <section className="rounded-xl border border-line-soft bg-surface-1 p-4">
        <h2 className="mb-3 text-sm font-medium text-zinc-300">Diagnóstico</h2>
        <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-zinc-500">Versão</dt><dd className="text-zinc-300">{sys?.version ?? '-'}</dd></div>
          <div><dt className="text-zinc-500">FFmpeg</dt><dd className="text-zinc-300">{sys?.ffmpeg ?? 'não encontrado'}</dd></div>
          <div><dt className="text-zinc-500">CPU</dt><dd className="text-zinc-300">{sys?.worker?.cpu?.model ?? '-'}</dd></div>
          <div><dt className="text-zinc-500">RAM disponível</dt><dd className="text-zinc-300">{sys?.worker?.memory ? formatBytes(sys.worker.memory.available_bytes ?? 0) : '-'}</dd></div>
          <div><dt className="text-zinc-500">GPU (CUDA)</dt><dd className="text-zinc-300">{sys?.worker?.gpu?.cuda_devices ? `${sys.worker.gpu.cuda_devices} detectada(s)` : 'nenhuma'}</dd></div>
          <div><dt className="text-zinc-500">Modelo recomendado</dt><dd className="text-zinc-300">{sys?.worker?.recommended_model ?? '-'}</dd></div>
          <div><dt className="text-zinc-500">Disco livre</dt><dd className="text-zinc-300">{sys?.disk ? formatBytes(sys.disk.free) : '-'}</dd></div>
          <div><dt className="text-zinc-500">Faster-Whisper</dt><dd className="text-zinc-300">{sys?.worker?.packages?.['faster_whisper'] ?? sys?.workerError ?? '-'}</dd></div>
          <div><dt className="text-zinc-500">CTranslate2</dt><dd className="text-zinc-300">{sys?.worker?.packages?.['ctranslate2'] ?? '-'}</dd></div>
        </dl>
      </section>
    </div>
  );
}
