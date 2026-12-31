import { describe, expect, it } from 'vitest';
import { toAss, toAssColor, toAssTime } from '../src/modules/export/ass.js';
import { DEFAULT_SUBTITLE_STYLE } from '../src/database/types.js';
import { DEFAULT_RULES, type Cue } from '../src/modules/subtitles/types.js';

const cue = (over: Partial<Cue> = {}): Cue => ({
  startMs: 500, endMs: 2500, sourceText: 'Hello.', translatedText: 'Olá.',
  confidence: 0.9, lowConfidence: false, ...over,
});

describe('toAssColor', () => {
  it('converte RGB para BGR com alpha', () => {
    expect(toAssColor('#ff0000')).toBe('&H000000FF');
    expect(toAssColor('#00ff00', 0.5)).toBe('&H8000FF00');
    expect(toAssColor('ffffff')).toBe('&H00FFFFFF');
  });
});

describe('toAssTime', () => {
  it('formata em H:MM:SS.cc', () => {
    expect(toAssTime(0)).toBe('0:00:00.00');
    expect(toAssTime(3661230)).toBe('1:01:01.23');
  });
});

describe('toAss', () => {
  it('gera cabeçalho, estilo e eventos válidos', () => {
    const ass = toAss([cue(), cue({ startMs: 3000, endMs: 5000, translatedText: 'Tchau {mundo}' })], {
      width: 1920, height: 1080, style: DEFAULT_SUBTITLE_STYLE, rules: DEFAULT_RULES, kind: 'translated',
    });
    expect(ass).toContain('PlayResX: 1920');
    expect(ass).toContain('PlayResY: 1080');
    expect(ass).toContain('Style: Default,Inter,48');
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.50,Default,,0,0,0,,Olá.');
    expect(ass).toContain('(mundo)'); // chaves escapadas
  });

  it('usa texto original quando kind=original', () => {
    const ass = toAss([cue()], { width: 1280, height: 720, style: DEFAULT_SUBTITLE_STYLE, rules: DEFAULT_RULES, kind: 'original' });
    expect(ass).toContain('Hello.');
    expect(ass).not.toContain('Olá.');
  });

  it('fundo semitransparente usa BorderStyle 3', () => {
    const style = { ...DEFAULT_SUBTITLE_STYLE, background: true, bgOpacity: 0.5 };
    const ass = toAss([cue()], { width: 1920, height: 1080, style, rules: DEFAULT_RULES, kind: 'translated' });
    expect(ass).toMatch(/,\s*3,\s*\d+,\s*\d+,\s*2,/); // borderStyle=3 com alignment=2
  });

  it('fonte grande quebra dentro da tela; com fundo não há sombra duplicada', () => {
    const style = { ...DEFAULT_SUBTITLE_STYLE, background: true, bgOpacity: 1, shadow: true };
    const ass = toAss([cue()], { width: 1920, height: 1080, style, rules: DEFAULT_RULES, kind: 'translated' });
    expect(ass).toContain('WrapStyle: 0');
    expect(ass).toMatch(/,3,9,0,2,/); // caixa, margem interna, sem sombra, centralizada embaixo
  });

  it('posição superior usa alinhamento 8', () => {
    const style = { ...DEFAULT_SUBTITLE_STYLE, position: 'top' as const };
    const ass = toAss([cue()], { width: 1920, height: 1080, style, rules: DEFAULT_RULES, kind: 'translated' });
    expect(ass).toMatch(/,8,\d+,\d+,\d+,/);
  });
});
