import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Merge, Plus, Scissors, Trash2 } from 'lucide-react';
import type { Segment } from '../../types';
import { formatMs } from '../../hooks';

export type SegmentAction =
  | { type: 'split'; atMs?: number }
  | { type: 'merge' }
  | { type: 'delete' }
  | { type: 'duplicate' }
  | { type: 'insert' };

interface Props {
  segments: Segment[];
  selectedId: string | null;
  playheadMs: number;
  onSelect: (id: string) => void;
  onPatch: (id: string, patch: Partial<Pick<Segment, 'startMs' | 'endMs' | 'sourceText' | 'translatedText' | 'reviewStatus'>>) => void;
  onAction: (id: string, action: SegmentAction) => void;
}

// Enquanto o campo está em edição, mostra o rascunho; fora dela, sempre o valor vindo do servidor.
function TimeInput({ value, onCommit, label }: { value: number; onCommit: (v: number) => void; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? formatMs(value);

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const m = /^(?:(\d+):)?(\d{1,2})[.:](\d{1,3})$/.exec(draft.trim());
    if (!m) return;
    const ms = (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + Number(m[3]);
    if (Number.isFinite(ms) && ms !== value) onCommit(ms);
  };

  return (
    <input
      value={text}
      title={label}
      onFocus={() => setDraft(formatMs(value))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }}
      className="w-[86px] rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[11px] text-zinc-500 hover:border-line focus:border-accent focus:bg-surface-2 focus:text-zinc-200"
    />
  );
}

function TextCell({ value, onCommit, placeholder }: { value: string; onCommit: (v: string) => void; placeholder: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  // Esc dispara blur() na hora, antes do re-render: o cancelamento precisa ser visto pelo onBlur via ref.
  const cancelled = useRef(false);
  const text = draft ?? value;
  return (
    <textarea
      value={text}
      rows={Math.min(4, Math.max(1, Math.ceil(text.length / 40)))}
      onFocus={() => { cancelled.current = false; setDraft(value); }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const edited = draft;
        setDraft(null);
        if (!cancelled.current && edited !== null && edited !== value) onCommit(edited);
        cancelled.current = false;
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') { cancelled.current = true; (e.target as HTMLElement).blur(); } }}
      placeholder={placeholder}
      className="w-full resize-none rounded border border-transparent bg-transparent px-1.5 py-1 text-sm text-zinc-200 hover:border-line focus:border-accent focus:bg-surface-2"
    />
  );
}

const btn = 'rounded p-1 text-zinc-500 hover:bg-surface-3 hover:text-zinc-200 disabled:opacity-30';

export function SegmentList({ segments, selectedId, playheadMs, onSelect, onPatch, onAction }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  // Rola até o segmento selecionado quando muda (selectedId é o gatilho; o efeito só lê a ref).
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- dependência usada como gatilho
  }, [selectedId]);

  return (
    <div ref={listRef} className="flex flex-col divide-y divide-line-soft overflow-y-auto rounded-xl border border-line-soft bg-surface-1">
      {segments.map((s, i) => {
        const active = playheadMs >= s.startMs && playheadMs <= s.endMs;
        const sel = s.id === selectedId;
        return (
          <div
            key={s.id}
            ref={sel ? selectedRef : undefined}
            onClick={() => onSelect(s.id)}
            className={`group cursor-pointer px-3 py-2 transition-colors ${
              sel ? 'bg-accent/10' : active ? 'bg-surface-2' : 'hover:bg-surface-2/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className={`w-6 text-[11px] ${sel ? 'text-accent' : 'text-zinc-600'}`}>{i + 1}</span>
                <TimeInput label="Início" value={s.startMs} onCommit={(v) => onPatch(s.id, { startMs: Math.min(v, s.endMs - 100) })} />
                <span className="text-[10px] text-zinc-700">→</span>
                <TimeInput label="Fim" value={s.endMs} onCommit={(v) => onPatch(s.id, { endMs: Math.max(v, s.startMs + 100) })} />
                {s.lowConfidence && <AlertTriangle size={12} className="text-amber-400" aria-label="baixa confiança" />}
                {s.reviewStatus === 'reviewed' && <CheckCircle2 size={12} className="text-emerald-400" aria-label="revisado" />}
              </div>
              <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                <button className={btn} title="Dividir no playhead (ou no meio)" onClick={(e) => { e.stopPropagation(); onAction(s.id, { type: 'split', atMs: playheadMs }); }}><Scissors size={13} /></button>
                <button className={btn} title="Unir com o próximo" onClick={(e) => { e.stopPropagation(); onAction(s.id, { type: 'merge' }); }} disabled={i === segments.length - 1}><Merge size={13} /></button>
                <button className={btn} title="Duplicar" onClick={(e) => { e.stopPropagation(); onAction(s.id, { type: 'duplicate' }); }}><Copy size={13} /></button>
                <button className={btn} title="Excluir" onClick={(e) => { e.stopPropagation(); onAction(s.id, { type: 'delete' }); }}><Trash2 size={13} /></button>
              </div>
            </div>
            <div className="mt-1 space-y-1 pl-7" onClick={(e) => e.stopPropagation()}>
              <div className="px-1.5 text-[13px] text-zinc-500">{s.sourceText}</div>
              <TextCell
                value={s.translatedText}
                placeholder="Tradução…"
                onCommit={(v) => onPatch(s.id, { translatedText: v, reviewStatus: 'reviewed' })}
              />
            </div>
          </div>
        );
      })}
      <button
        onClick={() => onAction(segments.at(-1)?.id ?? '', { type: 'insert' })}
        className="flex items-center justify-center gap-2 py-3 text-xs text-zinc-500 hover:bg-surface-2 hover:text-zinc-300"
      >
        <Plus size={14} /> Adicionar legenda no final
      </button>
    </div>
  );
}
