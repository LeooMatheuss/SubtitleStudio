import { Pause, Play } from 'lucide-react';
import { api } from '../services/api';
import { usePoll } from '../hooks';
import { ProjectRow } from '../components/ProjectRow';

export function QueuePage() {
  const { data: queue, refresh } = usePoll(() => api.queue(), 1500);
  const jobs = queue?.jobs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-100">Fila de processamento</h1>
          <p className="text-sm text-zinc-500">
            {queue?.running ? `${queue.running} em execução` : 'Nada em execução'} · {jobs.filter((j) => j.status === 'queued').length} na fila
          </p>
        </div>
        <button
          onClick={() => void (queue?.paused ? api.resumeQueue() : api.pauseQueue()).then(refresh)}
          className="flex items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm text-zinc-300 hover:bg-surface-2"
        >
          {queue?.paused ? <><Play size={15} /> Retomar fila</> : <><Pause size={15} /> Pausar fila</>}
        </button>
      </div>

      {queue?.paused && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
          Fila pausada — os vídeos em execução continuam até terminar a etapa atual; novos não são iniciados.
        </p>
      )}

      {queue?.lowMemory && !queue.paused && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
          Pouca memória livre — novos vídeos aguardam até a memória ficar acima do limite definido em Configurações.
        </p>
      )}

      <div className="space-y-2">
        {jobs.map((j) => j.project && (
          <ProjectRow key={j.id} project={j.project} onCancel={(id) => void api.cancelProject(id).then(refresh)} />
        ))}
        {!jobs.length && (
          <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-zinc-500">
            Fila vazia. Importe vídeos em <b>Novo projeto</b> para começar.
          </p>
        )}
      </div>
    </div>
  );
}
