import { useCallback, useRef, useState } from 'react';
import type { Segment } from '../../types';

interface Props {
  segments: Segment[];
  durationMs: number;
  currentMs: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSeek: (ms: number) => void;
  onResize: (id: string, startMs: number, endMs: number) => void;
  onMove: (id: string, startMs: number, endMs: number) => void;
}

const MIN_MS = 150;

type Drag =
  | { kind: 'seek'; startX: number }
  | { kind: 'left' | 'right' | 'move'; id: string; startX: number; origStart: number; origEnd: number; min: number; max: number };

/** Trilha de segmentos com zoom; clique = seleção+seek, bordas = redimensionar, corpo = mover. */
export function Timeline({ segments, durationMs, currentMs, selectedId, onSelect, onSeek, onResize, onMove }: Props) {
  const [pxPerSec, setPxPerSec] = useState(60);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  // Prévia do arraste: estado para o render, ref para o pointerup ler o último valor sem esperar re-render.
  const [preview, setPreview] = useState<{ id: string; startMs: number; endMs: number } | null>(null);
  const live = useRef<{ id: string; startMs: number; endMs: number } | null>(null);

  const msToPx = useCallback((ms: number) => (ms / 1000) * pxPerSec, [pxPerSec]);
  const pxToMs = useCallback((px: number) => (px / pxPerSec) * 1000, [pxPerSec]);
  const trackMs = Math.max(durationMs, (segments.at(-1)?.endMs ?? 0) + 2000, 10_000);
  const width = msToPx(trackMs);

  // Limites do arraste (ENG-010): não invadir os vizinhos. Quem já sobrepõe (ex.: após "Duplicar") não limita.
  const bounds = (seg: Segment) => {
    let min = 0;
    let max = Number.POSITIVE_INFINITY;
    for (const o of segments) {
      if (o.id === seg.id || (o.startMs < seg.endMs && seg.startMs < o.endMs)) continue;
      if (o.endMs <= seg.startMs) min = Math.max(min, o.endMs);
      else max = Math.min(max, o.startMs);
    }
    return { min, max };
  };

  const msFromEvent = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(trackMs, pxToMs(clientX - rect.left)));
  };

  const onPointerDown = (e: React.PointerEvent, d: Drag) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = d;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'seek') {
      onSeek(msFromEvent(e.clientX));
      return;
    }
    const delta = pxToMs(e.clientX - d.startX);
    let next: { id: string; startMs: number; endMs: number };
    if (d.kind === 'left') {
      const start = Math.max(d.min, Math.min(d.origStart + delta, d.origEnd - MIN_MS));
      next = { id: d.id, startMs: start, endMs: d.origEnd };
    } else if (d.kind === 'right') {
      const end = Math.min(d.max, Math.max(d.origStart + MIN_MS, d.origEnd + delta));
      next = { id: d.id, startMs: d.origStart, endMs: end };
    } else {
      const len = d.origEnd - d.origStart;
      const start = Math.max(d.min, Math.min(d.origStart + delta, d.max - len));
      next = { id: d.id, startMs: start, endMs: start + len };
    }
    live.current = next;
    setPreview(next);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'seek') {
      onSeek(msFromEvent(e.clientX));
      return;
    }
    const v = live.current;
    live.current = null;
    setPreview(null);
    if (!v || v.id !== d.id) return;
    if (d.kind === 'move') onMove(d.id, Math.round(v.startMs), Math.round(v.endMs));
    else onResize(d.id, Math.round(v.startMs), Math.round(v.endMs));
  };

  // Marcas de tempo a cada ~100px
  const tickMs = pxPerSec >= 90 ? 1000 : pxPerSec >= 45 ? 2000 : 5000;
  const ticks: number[] = [];
  for (let t = 0; t <= trackMs; t += tickMs) ticks.push(t);

  return (
    <div className="rounded-xl border border-line-soft bg-surface-1">
      <div className="flex items-center justify-between border-b border-line-soft px-3 py-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">Linha do tempo</span>
        <div className="flex items-center gap-2 text-[11px] text-zinc-500">
          <span>zoom</span>
          <input type="range" min={20} max={200} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} className="w-24 accent-accent" />
        </div>
      </div>
      <div className="overflow-x-auto">
        <div
          ref={trackRef}
          className="relative select-none"
          style={{ width, height: 74 }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { kind: 'seek', startX: e.clientX };
            onSeek(msFromEvent(e.clientX));
          }}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {/* réguas */}
          {ticks.map((t) => (
            <div key={t} className="absolute top-0 h-3 border-l border-line" style={{ left: msToPx(t) }}>
              <span className="absolute left-0.5 top-0 text-[9px] text-zinc-600">{Math.floor(t / 1000)}s</span>
            </div>
          ))}
          {/* playhead */}
          <div className="pointer-events-none absolute top-0 h-full w-px bg-accent" style={{ left: msToPx(currentMs) }}>
            <div className="absolute -left-1 top-0 h-2 w-2 rotate-45 bg-accent" />
          </div>
          {/* segmentos */}
          {segments.map((s) => {
            const ov = preview?.id === s.id ? preview : undefined;
            const start = ov?.startMs ?? s.startMs;
            const end = ov?.endMs ?? s.endMs;
            const sel = s.id === selectedId;
            return (
              <div
                key={s.id}
                className={`group absolute top-5 h-9 cursor-grab rounded border px-1 text-[10px] leading-8 transition-colors ${
                  sel ? 'border-accent bg-accent/25 text-accent' : 'border-line bg-surface-3 text-zinc-400 hover:border-zinc-500'
                }`}
                style={{ left: msToPx(start), width: Math.max(4, msToPx(end - start)) }}
                title={`${s.translatedText || s.sourceText}`}
                onPointerDown={(e) => onPointerDown(e, { kind: 'move', id: s.id, startX: e.clientX, origStart: s.startMs, origEnd: s.endMs, ...bounds(s) })}
                onClick={(e) => { e.stopPropagation(); onSelect(s.id); }}
              >
                <span className="block truncate px-1">{s.translatedText || s.sourceText || '·'}</span>
                {/* alças de redimensionamento */}
                <div
                  className="absolute -left-1 top-0 h-full w-2 cursor-ew-resize rounded-l bg-accent/0 group-hover:bg-accent/40"
                  onPointerDown={(e) => onPointerDown(e, { kind: 'left', id: s.id, startX: e.clientX, origStart: s.startMs, origEnd: s.endMs, ...bounds(s) })}
                />
                <div
                  className="absolute -right-1 top-0 h-full w-2 cursor-ew-resize rounded-r bg-accent/0 group-hover:bg-accent/40"
                  onPointerDown={(e) => onPointerDown(e, { kind: 'right', id: s.id, startX: e.clientX, origStart: s.startMs, origEnd: s.endMs, ...bounds(s) })}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

