import type { Cue, SubtitleRules } from './types.js';

const BREAK_CHARS = /([,;:!?.])\s+/;

/** Divide o texto em até maxLines linhas equilibradas, respeitando maxCharsPerLine. */
export function wrapText(text: string, rules: SubtitleRules): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lines: string[] = [];
  let rest = clean;
  while (rest.length > rules.maxCharsPerLine && lines.length < rules.maxLines - 1) {
    let cut = -1;
    // Prefere quebrar após pontuação na primeira metade do limite útil.
    const window = rest.slice(0, rules.maxCharsPerLine + 1);
    const punct = [...window.matchAll(new RegExp(BREAK_CHARS.source, 'g'))];
    if (punct.length) {
      const last = punct[punct.length - 1]!;
      cut = last.index! + last[1]!.length;
    }
    if (cut < rules.maxCharsPerLine * 0.4) {
      const sp = window.lastIndexOf(' ');
      if (sp > 0) cut = sp;
    }
    if (cut <= 0) cut = rules.maxCharsPerLine;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  lines.push(rest);
  return lines.join('\n');
}

const cps = (text: string, durationMs: number) => (text.replace(/\n/g, ' ').length / Math.max(1, durationMs)) * 1000;

/**
 * Ajusta tempos: sem sobreposição, duração mínima, gap mínimo.
 * Nunca antecipa o início (a fala manda); só estica o fim quando há espaço.
 */
export function fixTiming(cues: Cue[], rules: SubtitleRules, mediaDurationMs: number | null): Cue[] {
  const out = cues.map((c) => ({ ...c }));
  out.sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < out.length; i++) {
    const cue = out[i]!;
    const next = out[i + 1];
    const maxEnd = next ? next.startMs - rules.gapMs : (mediaDurationMs ?? Number.MAX_SAFE_INTEGER);
    if (cue.endMs <= cue.startMs) cue.endMs = cue.startMs + rules.minDurationMs;
    const text = cue.translatedText || cue.sourceText;
    // Duração mínima.
    if (cue.endMs - cue.startMs < rules.minDurationMs) {
      cue.endMs = cue.startMs + rules.minDurationMs;
    }
    // Velocidade de leitura: estica se houver espaço.
    const needed = (text.length / rules.maxCps) * 1000;
    if (cue.endMs - cue.startMs < needed) {
      cue.endMs = Math.min(cue.startMs + needed, cue.startMs + rules.maxDurationMs * 1.5, maxEnd);
    }
    if (cue.endMs > maxEnd) cue.endMs = Math.max(cue.startMs + 200, maxEnd);
    if (cue.endMs <= cue.startMs) cue.endMs = cue.startMs + 200;
    if (next && cue.endMs + rules.gapMs > next.startMs && cue.startMs >= next.startMs) {
      // startMs invadindo o próximo: empurra o próximo não é permitido; encurta este.
      cue.endMs = Math.max(cue.startMs + 200, next.startMs - rules.gapMs);
    }
  }
  // Segunda passada: remove sobreposições residuais.
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1]!;
    const cue = out[i]!;
    if (prev.endMs > cue.startMs) prev.endMs = Math.max(prev.startMs + 200, cue.startMs - rules.gapMs);
  }
  return out;
}

export function cueTextForExport(cue: Cue, rules: SubtitleRules, kind: 'translated' | 'original'): string {
  const raw = kind === 'translated' ? (cue.translatedText || cue.sourceText) : cue.sourceText;
  return wrapText(raw, rules);
}
