import type { ProjectStatus } from '../types';

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  imported: 'Aguardando',
  queued: 'Na fila',
  preparing_audio: 'Preparando áudio',
  transcribing: 'Transcrevendo',
  translating: 'Traduzindo',
  syncing: 'Sincronizando',
  awaiting_review: 'Revisar',
  exporting: 'Exportando',
  completed: 'Concluído',
  failed: 'Falhou',
  cancelled: 'Cancelado',
};

const STYLE: Record<ProjectStatus, string> = {
  imported: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  queued: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  preparing_audio: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  transcribing: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  translating: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  syncing: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  awaiting_review: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  exporting: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  completed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  failed: 'bg-red-500/15 text-red-300 border-red-500/30',
  cancelled: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

export const ACTIVE_STATUSES: ProjectStatus[] = ['preparing_audio', 'transcribing', 'translating', 'syncing', 'exporting'];

export function StatusBadge({ status }: { status: ProjectStatus }) {
  const active = ACTIVE_STATUSES.includes(status);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STYLE[status]}`}>
      {active && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {STATUS_LABEL[status]}
    </span>
  );
}
