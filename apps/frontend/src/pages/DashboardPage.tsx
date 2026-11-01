import { Link } from 'react-router-dom';
import { PlusCircle } from 'lucide-react';
import { api } from '../services/api';
import { usePoll } from '../hooks';
import { ProjectRow } from '../components/ProjectRow';
import { Dropzone } from '../components/Dropzone';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import type { ProjectStatus } from '../types';

const GROUPS: { title: string; statuses: ProjectStatus[] }[] = [
  { title: 'Em processamento', statuses: ['queued', 'preparing_audio', 'transcribing', 'translating', 'syncing', 'exporting'] },
  { title: 'Aguardando revisão', statuses: ['awaiting_review'] },
];

export function DashboardPage() {
  const navigate = useNavigate();
  const [importError, setImportError] = useState<string | null>(null);
  const { data, refresh } = usePoll(() => api.listProjects({ limit: '100' }), 2000);
  const projects = data?.items ?? [];

  const quickUpload = async (files: File[]) => {
    setImportError(null);
    try {
      const { results } = await api.uploadFiles(files);
      const ids = results.filter((r) => r.ok && r.projectId).map((r) => r.projectId!);
      for (const id of ids) await api.processProject(id, {});
      const failed = results.filter((r) => !r.ok);
      if (failed.length) setImportError(failed.map((f) => `${f.filename}: ${f.error}`).join(' · '));
      void refresh();
      if (ids.length) navigate('/fila');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-100">Dashboard</h1>
          <p className="text-sm text-zinc-500">Transcreva e traduza seus vídeos localmente</p>
        </div>
        <Link
          to="/novo"
          className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90"
        >
          <PlusCircle size={16} /> Novo projeto
        </Link>
      </div>

      <Dropzone onFiles={quickUpload} />
      {importError && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">{importError}</p>}

      {GROUPS.map((g) => {
        const items = projects.filter((p) => g.statuses.includes(p.status));
        if (!items.length) return null;
        return (
          <section key={g.title}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{g.title} ({items.length})</h2>
            <div className="space-y-2">
              {items.map((p) => <ProjectRow key={p.id} project={p} onCancel={(id) => void api.cancelProject(id).then(refresh)} />)}
            </div>
          </section>
        );
      })}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Projetos recentes</h2>
          <Link to="/projetos" className="text-xs text-accent hover:underline">Ver todos</Link>
        </div>
        <div className="space-y-2">
          {projects.filter((p) => !GROUPS.some((g) => g.statuses.includes(p.status))).slice(0, 8).map((p) => (
            <ProjectRow key={p.id} project={p} />
          ))}
          {!projects.length && (
            <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-zinc-500">
              Nenhum projeto ainda. Arraste um vídeo acima para começar.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
