import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, Download, FolderOpen, Languages, Play, RotateCcw, Save, Trash2, X,
} from 'lucide-react';
import { api } from '../services/api';
import { usePoll, formatBytes, formatDuration } from '../hooks';
import { ProgressBar } from '../components/ProgressBar';
import { StatusBadge, ACTIVE_STATUSES } from '../components/StatusBadge';
import { VideoPlayer, type PlayerHandle } from '../components/player/VideoPlayer';
import { Timeline } from '../components/editor/Timeline';
import { SegmentList, type SegmentAction } from '../components/editor/SegmentList';
import { StylePanel } from '../components/editor/StylePanel';
import { SearchReplace } from '../components/editor/SearchReplace';
import type { Segment, SubtitleStyle } from '../types';

type SaveState = 'idle' | 'saving' | 'saved';

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

// Referência estável: `?? []` criaria um array novo a cada render e invalidaria os useCallback.
const NO_SEGMENTS: Segment[] = [];

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const playerRef = useRef<PlayerHandle>(null);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [replaced, setReplaced] = useState<number | null>(null);
  const [styleOverride, setStyleOverride] = useState<SubtitleStyle | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const { data, refresh } = usePoll(() => api.getProject(id!), 2500, !!id);
  const project = data?.project;
  const segments = data?.segments ?? NO_SEGMENTS;
  const files = data?.subtitleFiles ?? [];
  const style = styleOverride ?? project?.subtitleStyle;
  const active = project && (ACTIVE_STATUSES.includes(project.status) || project.status === 'queued');

  const markSaved = useCallback(() => {
    setSaveState('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => setSaveState('saved'), 400);
    setTimeout(() => setSaveState('idle'), 2200);
  }, []);

  const patchSegment = useCallback(async (segId: string, patch: Parameters<typeof api.patchSegment>[1]) => {
    markSaved();
    try {
      await api.patchSegment(segId, patch);
      setEditError(null);
    } catch (err) {
      // Ex.: tempo recusado por sobrepor outra legenda (ENG-010). Antes o erro sumia sem aviso
      // e o indicador ainda mostrava "Salvo".
      clearTimeout(saveTimer.current);
      setSaveState('idle');
      setEditError(err instanceof Error ? err.message : String(err));
    }
    void refresh();
  }, [markSaved, refresh]);

  // O aviso de edição some sozinho depois de alguns segundos.
  useEffect(() => {
    if (!editError) return;
    const t = setTimeout(() => setEditError(null), 6000);
    return () => clearTimeout(t);
  }, [editError]);

  const batch = useCallback(async (body: Record<string, unknown>) => {
    markSaved();
    try {
      await api.batchSegments(id!, body);
    } finally {
      void refresh();
    }
  }, [id, markSaved, refresh]);

  const onAction = useCallback((segId: string, action: SegmentAction) => {
    const last = segments.at(-1);
    switch (action.type) {
      case 'split':
        void batch({ action: 'split', segmentId: segId, atMs: action.atMs });
        break;
      case 'merge': case 'delete': case 'duplicate':
        void batch({ action: action.type, segmentId: segId });
        break;
      case 'insert':
        void batch({ action: 'insert', afterIdx: last ? last.idx : -1, atMs: last ? last.endMs + 100 : playheadMs });
        break;
    }
  }, [batch, segments, playheadMs]);

  const select = useCallback((segId: string | null) => setSelectedId(segId), []);

  const saveVideo = useCallback(async () => {
    setSaveError(null);
    try {
      await api.saveVideo(id!);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
    void refresh();
  }, [id, refresh]);

  const selectByIndex = useCallback((dir: 1 | -1) => {
    if (!segments.length) return;
    const cur = segments.findIndex((s) => s.id === selectedId);
    const next = Math.max(0, Math.min(segments.length - 1, (cur < 0 ? 0 : cur) + dir));
    const seg = segments[next]!;
    setSelectedId(seg.id);
    playerRef.current?.seekTo(seg.startMs + 10);
  }, [segments, selectedId]);

  // Atalhos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping()) return;
      const step = e.shiftKey ? 1000 : 5000;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          playerRef.current?.toggle();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          playerRef.current?.seekTo(Math.max(0, playheadMs - step));
          break;
        case 'ArrowRight':
          e.preventDefault();
          playerRef.current?.seekTo(playheadMs + step);
          break;
        case 'ArrowUp': case 'k': case 'K':
          e.preventDefault();
          selectByIndex(-1);
          break;
        case 'ArrowDown': case 'j': case 'J':
          e.preventDefault();
          selectByIndex(1);
          break;
        case 's': case 'S':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            void saveVideo();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playheadMs, selectByIndex, saveVideo]);

  const onStyleChange = useCallback((patch: Partial<SubtitleStyle>) => {
    setStyleOverride((s) => ({ ...(s ?? style!), ...patch }));
    markSaved();
    void api.updateStyle(id!, patch).then((r) => setStyleOverride(r.subtitleStyle)).catch(() => {});
  }, [id, style, markSaved]);

  if (!project) {
    return data === null ? <p className="text-zinc-500">Carregando…</p> : <p className="text-red-400">Projeto não encontrado.</p>;
  }

  const mediaMs = project.durationSec ? project.durationSec * 1000 : (segments.at(-1)?.endMs ?? 0) + 2000;
  const hasEditor = segments.length > 0;
  const selected = segments.find((s) => s.id === selectedId);

  return (
    <div className="space-y-4">
      {/* aviso de edição recusada: fixo, visível em qualquer ponto da rolagem */}
      {editError && (
        <div role="alert" className="fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-lg border border-red-500/40 bg-surface-1 px-4 py-3 text-sm text-red-300 shadow-lg">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{editError}</span>
          <button onClick={() => setEditError(null)} className="text-zinc-500 hover:text-zinc-200" title="Fechar"><X size={14} /></button>
        </div>
      )}
      {/* cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Link to="/projetos" className="mt-1 rounded-lg border border-line p-2 text-zinc-400 hover:bg-surface-2">
            <ArrowLeft size={16} />
          </Link>
          <div>
            <h1 className="text-lg font-semibold text-zinc-100">{project.originalFilename}</h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
              <span>{formatBytes(project.sizeBytes)}</span>
              <span>{formatDuration(project.durationSec)}</span>
              {project.detectedLanguage && <span>idioma: {project.detectedLanguage}</span>}
              {project.transcriptionModel && <span>modelo: {project.transcriptionModel}</span>}
              <span className={`transition-opacity ${saveState === 'idle' ? 'opacity-0' : 'opacity-100'}`}>
                {saveState === 'saving' ? 'Salvando…' : <span className="inline-flex items-center gap-1 text-emerald-400"><Check size={11} /> Salvo</span>}
              </span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={project.status} />
          {hasEditor && (
            <button
              onClick={() => setShowOriginal(!showOriginal)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs ${showOriginal ? 'border-accent/50 text-accent' : 'border-line text-zinc-400 hover:text-zinc-200'}`}
              title="Alternar entre tradução e texto original no player"
            >
              <Languages size={14} /> {showOriginal ? 'Original' : 'PT-BR'}
            </button>
          )}
          {hasEditor && !active && (
            <button
              onClick={() => void saveVideo()}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white ${
                project.unsavedChanges || !project.videoSavedAt ? 'bg-accent hover:bg-accent/90' : 'bg-emerald-600/80 hover:bg-emerald-600'
              }`}
              title="Gera o vídeo com as legendas atuais e sobrescreve o vídeo salvo (Ctrl+S)"
            >
              {project.unsavedChanges || !project.videoSavedAt ? <><Save size={15} /> Salvar vídeo</> : <><Check size={15} /> Vídeo salvo</>}
            </button>
          )}
          {project.status === 'imported' && (
            <button
              onClick={async () => { await api.processProject(project.id, {}); void refresh(); }}
              className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90"
            >
              <Play size={15} /> Processar
            </button>
          )}
          {['failed', 'cancelled', 'awaiting_review', 'completed'].includes(project.status) && (
            <button
              onClick={async () => {
                if (hasEditor && !confirm('Reprocessar traduz de novo com o motor escolhido nas Configurações (a transcrição é reaproveitada), descartando as edições feitas. Continuar?')) return;
                await api.processProject(project.id, {});
                void refresh();
              }}
              className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm text-zinc-300 hover:bg-surface-2"
              title="Traduzir novamente com o motor escolhido nas Configurações"
            >
              <RotateCcw size={15} /> Reprocessar
            </button>
          )}
          {active && (
            <button onClick={() => void api.cancelProject(project.id).then(refresh)}
              className="rounded-lg border border-line px-4 py-2 text-sm text-zinc-300 hover:border-red-500/40 hover:text-red-300">
              Cancelar
            </button>
          )}
          <button
            onClick={async () => {
              if (confirm('Excluir este projeto da plataforma?\n\nO vídeo já salvo na pasta "Meus Projetos" é mantido no seu computador.')) {
                await api.deleteProject(project.id);
                navigate('/projetos');
              }
            }}
            className="rounded-lg border border-line p-2 text-zinc-500 hover:border-red-500/40 hover:text-red-400"
            title="Excluir projeto"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* progresso */}
      {active && (
        <div className="space-y-2 rounded-xl border border-line-soft bg-surface-1 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-zinc-300">{project.stageMessage ?? 'Processando…'}</span>
            <span className="text-zinc-500">{Math.round(project.progress * 100)}%</span>
          </div>
          <ProgressBar value={project.progress} />
        </div>
      )}
      {(saveError || ((project.status === 'failed' || project.status === 'awaiting_review') && project.error)) && (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{saveError ?? project.error}</p>
      )}

      {/* vídeo salvo em "Meus Projetos" */}
      {hasEditor && (
        <section className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${
          project.unsavedChanges ? 'border-amber-500/30 bg-amber-500/5' : 'border-line-soft bg-surface-1'
        }`}>
          <div className="min-w-0 flex-1">
            {project.unsavedChanges ? (
              <p className="flex items-center gap-2 text-sm text-amber-300">
                <AlertTriangle size={15} /> Há alterações ainda não aplicadas ao vídeo. Clique em <b>Salvar vídeo</b> para sobrescrever.
              </p>
            ) : data?.savedVideoExists ? (
              <p className="flex items-center gap-2 text-sm text-emerald-300">
                <Check size={15} /> Vídeo legendado salvo{project.videoSavedAt ? ` em ${new Date(project.videoSavedAt).toLocaleString('pt-BR')}` : ''}
              </p>
            ) : active ? (
              <p className="text-sm text-zinc-400">O vídeo legendado será salvo automaticamente ao final.</p>
            ) : (
              <p className="text-sm text-zinc-400">O vídeo legendado ainda não foi salvo.</p>
            )}
            <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500" title={data?.outputPath ?? data?.outputRoot}>
              {data?.outputPath
                ? `${data.outputPath}/${project.outputVideo ?? ''}`
                : `${data?.outputRoot ?? 'Meus Projetos'}/${project.name}/`}
            </p>
          </div>
          <button
            onClick={() => void api.openFolder(project.id).catch((e) => setSaveError(e.message))}
            className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-zinc-300 hover:border-accent/50 hover:text-accent"
          >
            <FolderOpen size={14} /> Abrir pasta
          </button>
        </section>
      )}

      {/* editor */}
      {hasEditor ? (
        <>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            {/* painel esquerdo: segmentos */}
            <div className="order-2 max-h-[70vh] overflow-hidden xl:order-1">
              <SegmentList
                segments={segments}
                selectedId={selectedId}
                playheadMs={playheadMs}
                onSelect={(sid) => {
                  select(sid);
                  const s = segments.find((x) => x.id === sid);
                  if (s) playerRef.current?.seekTo(s.startMs + 10);
                }}
                onPatch={patchSegment}
                onAction={onAction}
              />
            </div>
            {/* painel direito: player + busca + estilo */}
            <div className="order-1 space-y-3 xl:order-2">
              <VideoPlayer
                ref={playerRef}
                src={`/api/projects/${project.id}/media`}
                hasVideo={project.hasVideo}
                segments={segments}
                style={style!}
                showOriginal={showOriginal}
                onTimeUpdate={setPlayheadMs}
              />
              <SearchReplace
                count={replaced}
                onReplace={async (opts) => {
                  markSaved();
                  const r = await api.batchSegments(id!, { action: 'replace', ...opts });
                  setReplaced(r.changed);
                  void refresh();
                }}
              />
              <StylePanel style={style!} onChange={onStyleChange} />
            </div>
          </div>
          {/* painel inferior: timeline */}
          <Timeline
            segments={segments}
            durationMs={mediaMs}
            currentMs={playheadMs}
            selectedId={selectedId}
            onSelect={(sid) => { select(sid); const s = segments.find((x) => x.id === sid); if (s) playerRef.current?.seekTo(s.startMs + 10); }}
            onSeek={(ms) => { setPlayheadMs(ms); playerRef.current?.seekTo(ms); }}
            onResize={(sid, s, e) => void patchSegment(sid, { startMs: s, endMs: e })}
            onMove={(sid, s, e) => void patchSegment(sid, { startMs: s, endMs: e })}
          />
          {selected && (
            <p className="text-[11px] text-zinc-600">
              Selecionado #{selected.idx + 1} · Espaço: play/pause · ←/→: ±5s (Shift: ±1s) · ↑/↓ ou J/K: legenda anterior/próxima · Ctrl+S: salvar vídeo
            </p>
          )}
        </>
      ) : !active ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-zinc-500">
          Este projeto ainda não tem legendas. Clique em <b>Processar</b> para transcrever e traduzir.
        </p>
      ) : null}

      {/* downloads */}
      {files.length > 0 && (
        <section className="rounded-xl border border-line-soft bg-surface-1 p-4">
          <h2 className="mb-3 text-sm font-medium text-zinc-300">Legendas geradas</h2>
          <div className="flex flex-wrap gap-2">
            {files.map((f) => (
              <a key={f} href={`/api/projects/${project.id}/subtitles/${encodeURIComponent(f)}`} download
                className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs text-zinc-200 hover:border-accent/50 hover:text-accent">
                <Download size={14} /> {f}
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
