import { newId } from '../../utils/paths.js';

/** Cue mutável para operações do editor (espelha Segment sem projectId). */
export interface EditableCue {
  id: string;
  idx: number;
  startMs: number;
  endMs: number;
  sourceText: string;
  translatedText: string;
  speaker: string | null;
  confidence: number | null;
  lowConfidence: boolean;
  reviewStatus: 'pending' | 'reviewed';
}

const reindex = (cues: EditableCue[]) => cues.forEach((c, i) => { c.idx = i; });
const sortByTime = (cues: EditableCue[]) => cues.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

function splitWords(text: string, ratio: number): [string, string] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return [text.trim(), ''];
  const cut = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

/** Divide um cue em dois. atMs opcional (playhead); senão divide no meio. */
export function opSplit(cues: EditableCue[], segmentId: string, atMs?: number): EditableCue[] {
  const out = cues.map((c) => ({ ...c }));
  const i = out.findIndex((c) => c.id === segmentId);
  if (i < 0) throw new Error('Segmento não encontrado');
  const cue = out[i]!;
  const splitAt = atMs !== undefined && atMs > cue.startMs + 100 && atMs < cue.endMs - 100
    ? Math.round(atMs)
    : Math.round((cue.startMs + cue.endMs) / 2);
  const ratio = (splitAt - cue.startMs) / Math.max(1, cue.endMs - cue.startMs);
  const [srcA, srcB] = splitWords(cue.sourceText, ratio);
  const [trA, trB] = splitWords(cue.translatedText, ratio);
  const first: EditableCue = { ...cue, endMs: splitAt, sourceText: srcA, translatedText: trA, reviewStatus: 'pending' };
  const second: EditableCue = {
    ...cue, id: newId(), startMs: splitAt, sourceText: srcB, translatedText: trB, reviewStatus: 'pending',
  };
  out.splice(i, 1, first, second);
  reindex(out);
  return out;
}

/** Une um cue ao próximo. */
export function opMerge(cues: EditableCue[], segmentId: string): EditableCue[] {
  const out = cues.map((c) => ({ ...c }));
  const i = out.findIndex((c) => c.id === segmentId);
  if (i < 0) throw new Error('Segmento não encontrado');
  const next = out[i + 1];
  if (!next) throw new Error('Não há segmento seguinte para unir');
  const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ');
  out[i] = {
    ...out[i]!,
    endMs: Math.max(out[i]!.endMs, next.endMs),
    sourceText: join(out[i]!.sourceText, next.sourceText),
    translatedText: join(out[i]!.translatedText, next.translatedText),
    lowConfidence: out[i]!.lowConfidence || next.lowConfidence,
    reviewStatus: 'pending',
  };
  out.splice(i + 1, 1);
  reindex(out);
  return out;
}

export function opDelete(cues: EditableCue[], segmentId: string): EditableCue[] {
  const out = cues.filter((c) => c.id !== segmentId).map((c) => ({ ...c }));
  if (out.length === cues.length) throw new Error('Segmento não encontrado');
  reindex(out);
  return out;
}

export function opDuplicate(cues: EditableCue[], segmentId: string): EditableCue[] {
  const out = cues.map((c) => ({ ...c }));
  const i = out.findIndex((c) => c.id === segmentId);
  if (i < 0) throw new Error('Segmento não encontrado');
  out.splice(i + 1, 0, { ...out[i]!, id: newId(), reviewStatus: 'pending' });
  reindex(out);
  return out;
}

/** Insere um cue vazio após `afterIdx` (-1 = no início). */
export function opInsert(cues: EditableCue[], afterIdx: number, atMs: number): EditableCue[] {
  const out = cues.map((c) => ({ ...c }));
  const prev = afterIdx >= 0 ? out[afterIdx] : undefined;
  const start = Math.max(0, Math.round(atMs));
  const endLimit = prev ? undefined : out[0]?.startMs;
  const cue: EditableCue = {
    id: newId(), idx: 0, startMs: start,
    endMs: Math.min(start + 2000, endLimit ?? start + 2000),
    sourceText: '', translatedText: '', speaker: null,
    confidence: null, lowConfidence: false, reviewStatus: 'pending',
  };
  out.splice(afterIdx + 1, 0, cue);
  sortByTime(out);
  reindex(out);
  return out;
}

/** Desloca tempos de um cue ou de todos a partir dele. */
export function opShift(cues: EditableCue[], segmentId: string | null, offsetMs: number, fromSegment: boolean): EditableCue[] {
  const out = cues.map((c) => ({ ...c }));
  const startIdx = fromSegment && segmentId ? out.findIndex((c) => c.id === segmentId) : 0;
  if (startIdx < 0) throw new Error('Segmento não encontrado');
  for (let i = startIdx; i < out.length; i++) {
    out[i]!.startMs = Math.max(0, out[i]!.startMs + offsetMs);
    out[i]!.endMs = Math.max(out[i]!.startMs + 100, out[i]!.endMs + offsetMs);
  }
  sortByTime(out);
  reindex(out);
  return out;
}

export interface ReplaceOptions {
  find: string;
  replace: string;
  field: 'sourceText' | 'translatedText';
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

/** Buscar e substituir em lote. Retorna quantos cues foram alterados. */
export function opReplaceAll(cues: EditableCue[], opts: ReplaceOptions): { cues: EditableCue[]; changed: number } {
  const { find, replace, field, caseSensitive = false, wholeWord = false } = opts;
  if (!find) throw new Error('Texto de busca vazio');
  const flags = caseSensitive ? 'g' : 'gi';
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  const re = new RegExp(pattern, flags);
  let changed = 0;
  const out = cues.map((c) => {
    const text = c[field];
    const next = text.replace(re, replace);
    if (next !== text) {
      changed++;
      return { ...c, [field]: next, reviewStatus: 'pending' as const };
    }
    return { ...c };
  });
  return { cues: out, changed };
}
