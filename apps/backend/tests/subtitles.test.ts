import { describe, expect, it } from 'vitest';
import { buildSourceCues } from '../src/modules/subtitles/segmenter.js';
import { fixTiming, wrapText, cueTextForExport } from '../src/modules/subtitles/layout.js';
import { distributeTranslation, groupIntoUnits } from '../src/modules/subtitles/sentences.js';
import { toSrt } from '../src/modules/subtitles/srt.js';
import { toVtt } from '../src/modules/subtitles/vtt.js';
import { DEFAULT_RULES, msToSrtTimestamp, type Cue, type TranscriptSegment } from '../src/modules/subtitles/types.js';

const word = (start: number, end: number, w: string, p = 0.95) => ({ start, end, word: w, probability: p });
const seg = (text: string, words: ReturnType<typeof word>[], start = 0, end = 5): TranscriptSegment => ({
  start, end, text, words, confidence: 0.9, lowConfidence: false,
});

describe('timestamps', () => {
  it('msToSrtTimestamp formata corretamente', () => {
    expect(msToSrtTimestamp(0)).toBe('00:00:00,000');
    expect(msToSrtTimestamp(3661234)).toBe('01:01:01,234');
    expect(msToSrtTimestamp(-5)).toBe('00:00:00,000');
  });
});

describe('segmenter', () => {
  it('mantém segmento curto como um cue', () => {
    const cues = buildSourceCues([seg(' hello world.', [word(0.1, 0.5, ' hello'), word(0.6, 1.0, ' world.')])], DEFAULT_RULES);
    expect(cues).toHaveLength(1);
    expect(cues[0]!.sourceText).toBe('hello world.');
    expect(cues[0]!.startMs).toBe(0);
  });

  it('divide segmento longo por palavras respeitando limite de caracteres', () => {
    const words = Array.from({ length: 40 }, (_, i) => word(i * 0.3, i * 0.3 + 0.25, ` palavra${i}`));
    const long: TranscriptSegment = { start: 0, end: 12, text: words.map((w) => w.word).join(''), words, confidence: 0.9, lowConfidence: false };
    const cues = buildSourceCues([long], DEFAULT_RULES);
    expect(cues.length).toBeGreaterThan(1);
    for (const c of cues) expect(c.sourceText.length).toBeLessThanOrEqual(90);
    // Ordem e cobertura temporal preservadas
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.startMs).toBeGreaterThanOrEqual(cues[i - 1]!.endMs);
  });
});

describe('tradução contextual', () => {
  it('agrupa cues da mesma frase', () => {
    const cues: Cue[] = [
      { startMs: 0, endMs: 900, sourceText: 'Hello,', translatedText: '', confidence: 1, lowConfidence: false },
      { startMs: 900, endMs: 2000, sourceText: 'how are you?', translatedText: '', confidence: 1, lowConfidence: false },
      { startMs: 2500, endMs: 4000, sourceText: 'I am fine.', translatedText: '', confidence: 1, lowConfidence: false },
    ];
    const units = groupIntoUnits(cues);
    expect(units).toHaveLength(2);
    expect(units[0]).toHaveLength(2);
  });

  it('redistribui a tradução proporcionalmente pelos cues', () => {
    const cues: Cue[] = [
      { startMs: 0, endMs: 1000, sourceText: 'Hello,', translatedText: '', confidence: 1, lowConfidence: false },
      { startMs: 1000, endMs: 2000, sourceText: 'how are you my friend?', translatedText: '', confidence: 1, lowConfidence: false },
    ];
    distributeTranslation(cues, 'Olá, como vai você meu amigo?');
    expect(cues[0]!.translatedText.length).toBeGreaterThan(0);
    expect(cues[1]!.translatedText.length).toBeGreaterThan(0);
    expect(`${cues[0]!.translatedText} ${cues[1]!.translatedText}`).toBe('Olá, como vai você meu amigo?');
  });
});

describe('layout e timing', () => {
  it('wrapText quebra em até maxLines linhas', () => {
    const text = 'Esta é uma frase bem longa que precisa ser quebrada em múltiplas linhas para caber na tela';
    const wrapped = wrapText(text, DEFAULT_RULES);
    const lines = wrapped.split('\n');
    expect(lines.length).toBeLessThanOrEqual(DEFAULT_RULES.maxLines);
    expect(lines.slice(0, -1).every((l) => l.length <= DEFAULT_RULES.maxCharsPerLine + 1)).toBe(true);
  });

  it('fixTiming remove sobreposições e respeita duração mínima', () => {
    const cues: Cue[] = [
      { startMs: 0, endMs: 500, sourceText: 'um', translatedText: 'one', confidence: 1, lowConfidence: false },
      { startMs: 550, endMs: 1200, sourceText: 'dois', translatedText: 'two', confidence: 1, lowConfidence: false },
      { startMs: 1100, endMs: 1600, sourceText: 'três', translatedText: 'three', confidence: 1, lowConfidence: false },
    ];
    const fixed = fixTiming(cues, DEFAULT_RULES, 5000);
    for (let i = 1; i < fixed.length; i++) {
      expect(fixed[i]!.startMs).toBeGreaterThanOrEqual(fixed[i - 1]!.endMs + DEFAULT_RULES.gapMs - 1);
    }
  });
});

describe('exportação SRT/VTT', () => {
  const cues: Cue[] = [
    { startMs: 500, endMs: 2500, sourceText: 'Hello there.', translatedText: 'Olá, pessoal.', confidence: 0.9, lowConfidence: false },
    { startMs: 3000, endMs: 5000, sourceText: 'How are you?', translatedText: 'Como vai você?', confidence: 0.9, lowConfidence: false },
  ];

  it('gera SRT válido com timestamps corretos', () => {
    const srt = toSrt(cues, DEFAULT_RULES, 'translated');
    expect(srt).toContain('1\n00:00:00,500 --> 00:00:02,500\nOlá, pessoal.');
    expect(srt).toContain('2\n00:00:03,000 --> 00:00:05,000\nComo vai você?');
  });

  it('gera SRT com texto original quando solicitado', () => {
    expect(toSrt(cues, DEFAULT_RULES, 'original')).toContain('Hello there.');
  });

  it('gera VTT com cabeçalho WEBVTT e timestamps com ponto', () => {
    const vtt = toVtt(cues, DEFAULT_RULES, 'translated');
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:00.500 --> 00:00:02.500');
  });
});
