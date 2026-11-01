import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { usePoll } from '../hooks';
import { ProjectRow } from '../components/ProjectRow';
import { STATUS_LABEL } from '../components/StatusBadge';

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'awaiting_review', label: STATUS_LABEL.awaiting_review },
  { value: 'completed', label: STATUS_LABEL.completed },
  { value: 'failed', label: STATUS_LABEL.failed },
  { value: 'cancelled', label: STATUS_LABEL.cancelled },
  { value: 'imported', label: STATUS_LABEL.imported },
  { value: 'queued,preparing_audio,transcribing,translating,syncing,exporting', label: 'Processando' },
];

export function ProjectsPage() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const { data, refresh } = usePoll(
    () => api.listProjects({ limit: '100', ...(status ? { status } : {}), ...(search ? { search } : {}) }),
    3000,
  );
  const projects = data?.items ?? [];
  const deletable = projects.filter((p) => !['queued', 'preparing_audio', 'transcribing', 'translating', 'syncing', 'exporting'].includes(p.status));

  const removeOne = async (id: string) => {
    if (!confirm('Excluir este projeto e seus arquivos gerados?')) return;
    await api.deleteProject(id);
    void refresh();
  };

  const clearList = async () => {
    const label = status ? 'os projetos exibidos neste filtro' : 'TODOS os projetos do histórico';
    if (!deletable.length) return;
    if (!confirm(`Excluir ${label} (${deletable.length} projeto(s))?\n\nIsso apaga os arquivos gerados e não pode ser desfeito.`)) return;
    const body = status ? { status: status.split(',') } : { ids: deletable.map((p) => p.id) };
    const r = await api.deleteProjects(body);
    setMessage(r.skipped.length
      ? `${r.deleted} excluído(s). ${r.skipped.length} em processamento foram mantidos.`
      : `${r.deleted} projeto(s) excluído(s) do histórico.`);
    setTimeout(() => setMessage(null), 4000);
    void refresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-100">Meus projetos</h1>
          <p className="text-sm text-zinc-500">
            {data?.total ?? 0} projeto(s) no histórico — vídeos e legendas ficam salvos até você excluir
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome…"
            className="w-56 rounded-lg border border-line bg-surface-1 px-3 py-2 text-sm text-zinc-200 placeholder-zinc-600"
          />
          <button
            onClick={() => void clearList()}
            disabled={!deletable.length}
            className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm text-zinc-400 hover:border-red-500/40 hover:text-red-300 disabled:opacity-40"
            title="Excluir os projetos exibidos (os em processamento são mantidos)"
          >
            <Trash2 size={15} /> Limpar lista
          </button>
        </div>
      </div>

      {message && (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">{message}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setStatus(f.value)}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${
              status === f.value ? 'border-accent bg-accent/15 text-accent' : 'border-line text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {projects.map((p) => (
          <ProjectRow
            key={p.id}
            project={p}
            onCancel={(id) => void api.cancelProject(id).then(refresh)}
            onDelete={removeOne}
          />
        ))}
        {!projects.length && (
          <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-zinc-500">
            Nenhum projeto encontrado.
          </p>
        )}
      </div>
    </div>
  );
}
