import type { Cue, SubtitleRules, TranscriptSegment, WordTiming } from './types.js';

const STRONG_BREAK = /[.!?…]["'”’)\]]?\s*$/;
const SOFT_BREAK = /[,;:""—–-]\s*$/;
const PAUSE_MS = 800;

function findBreak(text: string, maxChars: number, words: WordTiming[], idx: number): { count: number; offset: number } | null {
  // Procura no texto acumulado (das palavras) o último ponto forte/fraco antes de maxChars.
  const limit = Math.min(text.length, maxChars);
  let strong = -1; let soft = -1; let space = -1;
  for (let i = 0; i < limit; i++) {
    const slice = text.slice(0, i + 1);
    if (STRONG_BREAK.test(slice)) strong = i + 1;
    else if (SOFT_BREAK.test(slice)) soft = i + 1;
    else if (text[i] === ' ') space = i + 1;
  }
  const offset = strong > maxChars * 0.35 ? strong : soft > maxChars * 0.4 ? soft : space > maxChars * 0.5 ? space : -1;
  if (offset <= 0) return null;
  // Descobre quantas palavras cabem nesse deslocamento.
  let count = 0; let acc = 0;
  for (let j = idx; j < words.length; j++) {
    acc += words[j]!.word.length;
    if (acc > offset) break;
    count = j - idx + 1;
  }
  return count > 0 ? { count, offset } : null;
}

/** Divide um segmento do Whisper em cues usando timestamps por palavra. */
export function segmentToCues(seg: TranscriptSegment, rules: SubtitleRules): Cue[] {
  const words = (seg.words ?? []).filter((w) => w.word.trim());
  const startMs = Math.round(seg.start * 1000);
  const endMs = Math.round(seg.end * 1000);
  const base = { confidence: seg.confidence, lowConfidence: seg.lowConfidence };
  const maxSourceChars = rules.maxCharsPerLine * rules.maxLines;
  const maxDur = rules.maxDurationMs;

  if (!words.length || (endMs - startMs <= maxDur && seg.text.trim().length <= maxSourceChars)) {
    return [{ startMs, endMs, sourceText: seg.text.trim(), translatedText: '', ...base }];
  }

  const cues: Cue[] = [];
  let i = 0;
  while (i < words.length) {
    const remaining = words.slice(i);
    const text = remaining.map((w) => w.word).join('');
    const chunkStart = Math.round(words[i]!.start * 1000);
    const lastIdx = words.length - 1;
    const chunkEnd = Math.round(words[lastIdx]!.end * 1000);
    const dur = chunkEnd - chunkStart;
    if (remaining.length <= 2 || (text.length <= maxSourceChars && dur <= maxDur)) {
      cues.push({ startMs: chunkStart, endMs: chunkEnd, sourceText: text.trim(), translatedText: '', ...base });
      break;
    }
    // Limita pelo tempo: última palavra que começa antes de chunkStart+maxDur.
    let timeLimit = remaining.length;
    for (let j = 0; j < remaining.length; j++) {
      if (Math.round(remaining[j]!.end * 1000) - chunkStart > maxDur) { timeLimit = j + 1; break; }
    }
    const sub = remaining.slice(0, Math.max(1, timeLimit));
    const subText = sub.map((w) => w.word).join('');
    const split = subText.length > maxSourceChars ? findBreak(subText, maxSourceChars, sub, 0) : null;
    let take: number;
    if (split) {
      take = split.count;
    } else {
      take = 1;
      let acc = 0;
      for (let j = 0; j < sub.length; j++) {
        acc += sub[j]!.word.length;
        if (acc > maxSourceChars) break;
        take = j + 1;
      }
    }
    take = Math.min(take, sub.length);
    // Evita terminar num cue de uma palavra só no fim da frase.
    if (take === sub.length - 1 && words.length - i <= sub.length) take = sub.length;
    const chunk = sub.slice(0, take);
    const s = Math.round(chunk[0]!.start * 1000);
    const e = Math.round(chunk[chunk.length - 1]!.end * 1000);
    cues.push({ startMs: s, endMs: e, sourceText: chunk.map((w) => w.word).join('').trim(), translatedText: '', ...base });
    i += take;
  }
  return cues;
}

/** Quebra segmentos longos em pausas naturais (VAD já costuma fazer isso; reforço). */
export function buildSourceCues(segments: TranscriptSegment[], rules: SubtitleRules): Cue[] {
  const cues: Cue[] = [];
  for (const seg of segments) {
    cues.push(...segmentToCues(seg, rules));
  }
  // Divide por pausas internas maiores que PAUSE_MS.
  const out: Cue[] = [];
  for (const cue of cues) {
    out.push(cue);
  }
  return out.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export { PAUSE_MS };
