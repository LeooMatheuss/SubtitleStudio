import { CheckCircle2, Cpu, Download } from 'lucide-react';
import { api } from '../services/api';
import { usePoll } from '../hooks';
import { ProgressBar } from '../components/ProgressBar';
import type { ModelInfo } from '../types';

function ModelCard({ model, downloading, onDownload }: {
  model: ModelInfo;
  downloading?: { progress: number; status: string; error?: string };
  onDownload: () => void;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-line-soft bg-surface-1 px-4 py-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-3 text-zinc-400">
        <Cpu size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
          {model.label}
          {model.installed && <CheckCircle2 size={14} className="text-emerald-400" />}
          {model.license && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400">{model.license}</span>}
        </div>
        <p className="text-xs text-zinc-500">{model.description} · ~{model.size_mb} MB</p>
        {downloading?.status === 'running' && (
          <div className="mt-2"><ProgressBar value={downloading.progress} /></div>
        )}
        {downloading?.status === 'failed' && <p className="mt-1 text-xs text-red-400">{downloading.error ?? 'Falha no download'}</p>}
      </div>
      {!model.installed && (
        <button
          onClick={onDownload}
          disabled={downloading?.status === 'running'}
          className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs text-zinc-300 hover:border-accent/50 hover:text-accent disabled:opacity-50"
        >
          <Download size={13} /> {downloading?.status === 'running' ? 'Baixando…' : 'Baixar'}
        </button>
      )}
    </div>
  );
}

export function ModelsPage() {
  const { data, refresh } = usePoll(() => api.models(), 2000);
  const downloads = new Map((data?.downloads ?? []).map((d) => [`${d.kind}:${d.id}`, d]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-zinc-100">Modelos de IA</h1>
        <p className="text-sm text-zinc-500">
          Modelos baixados ficam em <code className="text-zinc-400">storage/models</code> e funcionam 100% offline.
        </p>
      </div>

      {data?.workerError && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          Worker de IA indisponível: {data.workerError}
        </p>
      )}

      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Transcrição (Faster-Whisper)</h2>
        <div className="space-y-2">
          {(data?.whisper ?? []).map((m) => (
            <ModelCard
              key={m.id} model={m}
              downloading={downloads.get(`whisper:${m.id}`)}
              onDownload={() => void api.downloadModel('whisper', m.id).then(refresh, refresh)}
            />
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Tradução</h2>
        <div className="space-y-2">
          {(data?.translation ?? []).map((m) => (
            <ModelCard
              key={m.id} model={m}
              downloading={downloads.get(`translation:${m.id}`)}
              onDownload={() => void api.downloadModel('translation', m.id).then(refresh, refresh)}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-600">
          O NLLB-200 tem licença CC-BY-NC 4.0 (só uso não comercial). O tradutor padrão é o Ollama com
          <code> qwen2.5:7b</code> (Apache 2.0), que pode ser usado comercialmente; ao oferecer como serviço, defina
          <code> ALLOW_NONCOMMERCIAL_MODELS=false</code> para bloquear o NLLB.
        </p>
      </section>
    </div>
  );
}
