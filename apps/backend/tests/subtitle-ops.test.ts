import { describe, expect, it } from 'vitest';
import {
  opDelete, opDuplicate, opInsert, opMerge, opReplaceAll, opShift, opSplit, type EditableCue,
} from '../src/modules/subtitles/ops.js';

let n = 0;
const cue = (over: Partial<EditableCue> = {}): EditableCue => ({
  id: `id-${++n}`, idx: 0, startMs: 0, endMs: 2000,
  sourceText: 'one two three four', translatedText: 'um dois três quatro',
  speaker: null, confidence: 0.9, lowConfidence: false, reviewStatus: 'pending', ...over,
});

const set3 = () => [
  cue({ id: 'a', startMs: 0, endMs: 2000 }),
  cue({ id: 'b', startMs: 2000, endMs: 4000, sourceText: 'five six', translatedText: 'cinco seis' }),
  cue({ id: 'c', startMs: 4000, endMs: 6000 }),
];

describe('opSplit', () => {
  it('divide no tempo do playhead e reparte o texto', () => {
    const out = opSplit([cue({ id: 'x', startMs: 0, endMs: 4000 })], 'x', 2000);
    expect(out).toHaveLength(2);
    expect(out[0]!.endMs).toBe(2000);
    expect(out[1]!.startMs).toBe(2000);
    expect(out[0]!.sourceText).toBe('one two');
    expect(out[1]!.sourceText).toBe('three four');
    expect(`${out[0]!.translatedText} ${out[1]!.translatedText}`).toBe('um dois três quatro');
    expect(out[1]!.idx).toBe(1);
  });

  it('divide no meio quando atMs está fora do cue', () => {
    const out = opSplit([cue({ id: 'x', startMs: 0, endMs: 4000 })], 'x', 99999);
    expect(out[1]!.startMs).toBe(2000);
  });
});

describe('opMerge / opDelete / opDuplicate / opInsert', () => {
  it('merge une textos e estende o fim', () => {
    const out = opMerge(set3(), 'a');
    expect(out).toHaveLength(2);
    expect(out[0]!.sourceText).toBe('one two three four five six');
    expect(out[0]!.endMs).toBe(4000);
  });

  it('merge no último falha', () => {
    expect(() => opMerge(set3(), 'c')).toThrow();
  });

  it('delete remove e reindexa', () => {
    const out = opDelete(set3(), 'b');
    expect(out.map((c) => c.id)).toEqual(['a', 'c']);
    expect(out[1]!.idx).toBe(1);
  });

  it('duplicate insere cópia logo após', () => {
    const out = opDuplicate(set3(), 'a');
    expect(out).toHaveLength(4);
    expect(out[1]!.sourceText).toBe(out[0]!.sourceText);
    expect(out[1]!.id).not.toBe('a');
  });

  it('insert adiciona cue vazio ordenado por tempo', () => {
    const out = opInsert(set3(), -1, 1000);
    expect(out).toHaveLength(4);
    expect(out[0]!.startMs).toBe(0);
  });
});

describe('opShift', () => {
  it('desloca todos os cues', () => {
    const out = opShift(set3(), null, 500, false);
    expect(out[0]!.startMs).toBe(500);
    expect(out[2]!.startMs).toBe(4500);
  });

  it('desloca só a partir do segmento', () => {
    const out = opShift(set3(), 'b', -1000, true);
    expect(out[0]!.startMs).toBe(0);
    expect(out[1]!.startMs).toBe(1000);
  });

  it('nunca gera tempo negativo', () => {
    const out = opShift(set3(), null, -5000, false);
    expect(out.every((c) => c.startMs >= 0)).toBe(true);
  });
});

describe('opReplaceAll', () => {
  it('substitui ignorando maiúsculas por padrão', () => {
    const cues = [
      cue({ translatedText: 'Olá MUNDO e mundo' }),
      cue({ translatedText: 'outro' }),
    ];
    const { cues: out, changed } = opReplaceAll(cues, { find: 'mundo', replace: 'planeta', field: 'translatedText' });
    expect(changed).toBe(1);
    expect(out[0]!.translatedText).toBe('Olá planeta e planeta');
  });

  it('respeita caseSensitive', () => {
    const cues = [cue({ translatedText: 'Mundo mundo' })];
    const { changed } = opReplaceAll(cues, { find: 'Mundo', replace: 'X', field: 'translatedText', caseSensitive: true });
    expect(changed).toBe(1);
  });

  it('wholeWord não substitui dentro de palavras', () => {
    const cues = [cue({ translatedText: 'mundinho mundo' })];
    const { cues: out } = opReplaceAll(cues, { find: 'mundo', replace: 'X', field: 'translatedText', wholeWord: true });
    expect(out[0]!.translatedText).toBe('mundinho X');
  });
});
