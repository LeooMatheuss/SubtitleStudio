import type { Cue } from './types.js';

const SENTENCE_END = /[.!?…]["'”’)\]]?\s*$/;
const MAX_UNIT_CHARS = 320;
const MAX_UNIT_CUES = 6;
const MAX_UNIT_GAP_MS = 3000;

/**
 * Agrupa cues em unidades de frase para tradução contextual:
 * uma "frase" pode cobrir vários cues (o Whisper corta no meio de sentenças).
 */
export function groupIntoUnits(cues: Cue[]): Cue[][] {
  const units: Cue[][] = [];
  let current: Cue[] = [];
  let chars = 0;
  for (const cue of cues) {
    const gap = current.length ? cue.startMs - current[current.length - 1]!.endMs : 0;
    const tooBig = chars + cue.sourceText.length > MAX_UNIT_CHARS || current.length >= MAX_UNIT_CUES;
    const tooFar = gap > MAX_UNIT_GAP_MS;
    if (current.length && (tooBig || tooFar)) {
      units.push(current);
      current = [];
      chars = 0;
    }
    current.push(cue);
    chars += cue.sourceText.length;
    if (SENTENCE_END.test(cue.sourceText)) {
      units.push(current);
      current = [];
      chars = 0;
    }
  }
  if (current.length) units.push(current);
  return units;
}

const joinUnit = (unit: Cue[]) => unit.map((c) => c.sourceText.trim()).join(' ').replace(/\s+/g, ' ');

function splitPreserving(text: string): string[] {
  const parts = text.split(/\s+/).filter(Boolean);
  return parts;
}

/**
 * Redistribui o texto traduzido de uma unidade (frase) pelos seus cues,
 * proporcional ao tamanho do texto original — preserva os timestamps.
 */
export function distributeTranslation(unit: Cue[], translated: string): void {
  const text = translated.trim();
  if (!text) return;
  if (unit.length === 1) {
    unit[0]!.translatedText = text;
    return;
  }
  const words = splitPreserving(text);
  const total = words.length;
  if (!total) return;
  const srcTotal = unit.reduce((a, c) => a + c.sourceText.trim().length, 0) || 1;
  let wi = 0;
  for (let i = 0; i < unit.length; i++) {
    const remainingCues = unit.length - i;
    const remainingWords = total - wi;
    if (remainingCues === 1) {
      unit[i]!.translatedText = words.slice(wi).join(' ');
      wi = total;
      break;
    }
    let count = Math.max(1, Math.round((unit[i]!.sourceText.trim().length / srcTotal) * total));
    count = Math.min(count, remainingWords - (remainingCues - 1));
    // Procura um ponto de quebra natural (vírgula/ponto) perto do alvo.
    const target = wi + count;
    let cut = target;
    for (let j = target; j > wi + Math.max(1, Math.floor(count / 2)) - 1 && j > wi; j--) {
      if (/[,;:]$/.test(words[j - 1]!)) { cut = j; break; }
    }
    if (cut - wi < 1) cut = target;
    unit[i]!.translatedText = words.slice(wi, cut).join(' ');
    wi = cut;
  }
  // Garantia: nenhum cue fica vazio.
  for (const cue of unit) {
    if (!cue.translatedText) cue.translatedText = '';
  }
}
