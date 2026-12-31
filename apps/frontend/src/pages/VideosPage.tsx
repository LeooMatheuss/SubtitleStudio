import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, Film, FolderOpen, Pencil } from 'lucide-react';
import { api } from '../services/api';
import { formatBytes, formatDuration, usePoll } from '../hooks';
import { ProjectRow } from '../components/ProjectRow';

const actionCls = 'flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs text-zinc-300 hover:border-accent/50 hover:text-accent';

/** Vídeos sendo legendados e os já salvos em "Meus Projetos", prontos para baixar. */
export function VideosPage() {
  const { data, error, refresh } = usePoll(() => api.videos(), 3000);
  const [actionError, setActionError] = useState<string | null>(null);
  const run = (action: Promise<unknown>) => {
    setActionError(null);
    void action.then(refresh).catch((err) => setActionError(err instanceof Error ? err.message : String(err)));
  };
  const shownError = actionError ?? error;
  const empty = 'rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-zinc-500';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-zinc-100">Vídeos legendados</h1>
        <p className="text-sm text-zinc-500">
          Cada vídeo pronto é salvo automaticamente em uma pasta própria
          {data && <> dentro de <span className="break-all font-mono text-xs text-zinc-400">{data.outputRoot}</span></>}
        </p>
      </div>

      {shownError && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{shownError}</p>}
      {!data && !error && <p className="text-sm text-zinc-500">Carregando…</p>}

      {data && (
        <>
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-zinc-300">Sendo legendados ({data.processing.length})</h2>
            {data.processing.map((p) => <ProjectRow key={p.id} project={p} onCancel={(id) => run(api.cancelProject(id))} />)}
            {!data.processing.length && <p className={empty}>Nenhum vídeo em legendagem agora.</p>}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-zinc-300">Prontos para baixar ({data.ready.length})</h2>
            {data.ready.map(({ project: p, videoSizeBytes }) => (
              <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line-soft bg-surface-1 px-4 py-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400"><Film size={18} /></div>
                <div className="min-w-40 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100" title={p.outputVideo ?? ''}>{p.outputVideo}</p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-zinc-500">
                    <span>{formatBytes(videoSizeBytes)}</span>
                    <span>{formatDuration(p.durationSec)}</span>
                    {p.videoSavedAt && <span>salvo em {new Date(p.videoSavedAt).toLocaleString('pt-BR')}</span>}
                  </p>
                  {p.unsavedChanges && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300">
                      <AlertTriangle size={11} /> Há edições que ainda não estão neste vídeo. Abra em Editar e clique em Salvar vídeo.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/projetos/${p.id}`} className={actionCls}><Pencil size={14} /> Editar</Link>
                  <button onClick={() => run(api.openFolder(p.id))} className={actionCls}><FolderOpen size={14} /> Abrir pasta</button>
                  <a href={api.videoUrl(p.id)} download className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white hover:bg-accent/90">
                    <Download size={14} /> Baixar
                  </a>
                </div>
              </div>
            ))}
            {!data.ready.length && <p className={empty}>Nenhum vídeo legendado salvo ainda.</p>}
          </section>
        </>
      )}
    </div>
  );
}
