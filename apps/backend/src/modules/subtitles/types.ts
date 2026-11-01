export interface WordTiming {
  start: number; // segundos
  end: number;
  word: string;
  probability: number;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  words: WordTiming[];
  confidence: number;
  lowConfidence: boolean;
}

export interface Cue {
  startMs: number;
  endMs: number;
  sourceText: string;
  translatedText: string;
  confidence: number | null;
  lowConfidence: boolean;
  speaker?: string | null;
}

export interface SubtitleRules {
  maxLines: number;
  maxCharsPerLine: number;
  minDurationMs: number;
  maxDurationMs: number;
  gapMs: number;
  maxCps: number;
}

export const DEFAULT_RULES: SubtitleRules = {
  maxLines: 2,
  maxCharsPerLine: 42,
  minDurationMs: 900,
  maxDurationMs: 7000,
  gapMs: 80,
  maxCps: 20,
};

export function msToSrtTimestamp(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = Math.floor((t % 60_000) / 1000);
  const milli = t % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(milli, 3)}`;
}

export function msToVttTimestamp(ms: number): string {
  return msToSrtTimestamp(ms).replace(',', '.');
}
