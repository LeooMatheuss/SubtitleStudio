import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, Film, Music, Trash2 } from 'lucide-react';
import type { Project } from '../types';
import { formatBytes, formatDuration } from '../hooks';
import { ProgressBar } from './ProgressBar';
import { ACTIVE_STATUSES, StatusBadge } from './StatusBadge';

export function ProjectRow({ project, onCancel, onDelete }: {
  project: Project;
  onCancel?: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  const active = ACTIVE_STATUSES.includes(project.status) || project.status === 'queued';
  return (
    <Link
      to={`/projetos/${project.id}`}
      className="flex items-center gap-4 rounded-xl border border-line-soft bg-surface-1 px-4 py-3 transition-colors hover:border-line hover:bg-surface-2"
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-zinc-400">
        {project.hasVideo ? <Film size={18} /> : <Music size={18} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-zinc-100">{project.originalFilename}</span>
          {project.duplicateOf && (
            <span className="flex items-center gap-1 text-[11px] text-amber-400" title="Arquivo idêntico a outro projeto">
              <Copy size={11} /> duplicado
            </span>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
          <span>{formatBytes(project.sizeBytes)}</span>
          <span>{formatDuration(project.durationSec)}</span>
          {project.width && <span>{project.width}×{project.height}</span>}
          {project.detectedLanguage && <span>idioma: {project.detectedLanguage}</span>}
          {project.videoSavedAt && (
            <span className="inline-flex items-center gap-1 text-emerald-400" title={`Vídeo legendado salvo${project.unsavedChanges ? ' (há alterações não salvas)' : ''}`}>
              <CheckCircle2 size={11} /> {project.unsavedChanges ? 'salvo*' : 'salvo'}
            </span>
          )}
          {project.transcriptionModel && <span>modelo: {project.transcriptionModel}</span>}
        </div>
        {active && (
          <div className="mt-2 flex items-center gap-3">
            <div className="flex-1"><ProgressBar value={project.progress} /></div>
            <span className="w-24 truncate text-right text-[11px] text-zinc-500">{project.stageMessage}</span>
          </div>
        )}
        {project.status === 'failed' && project.error && (
          <p className="mt-1 truncate text-[11px] text-red-400" title={project.error}>{project.error}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <StatusBadge status={project.status} />
        {active && onCancel && (
          <button
            onClick={(e) => { e.preventDefault(); onCancel(project.id); }}
            className="rounded-lg border border-line px-2.5 py-1 text-xs text-zinc-400 hover:border-red-500/40 hover:text-red-300"
          >
            Cancelar
          </button>
        )}
        {!active && onDelete && (
          <button
            onClick={(e) => { e.preventDefault(); onDelete(project.id); }}
            className="rounded-lg border border-line p-1.5 text-zinc-500 hover:border-red-500/40 hover:text-red-400"
            title="Excluir projeto e arquivos gerados"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </Link>
  );
}
