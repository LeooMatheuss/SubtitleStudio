import type { SubtitleStyle } from '../../database/types.js';
import { wrapText } from '../subtitles/layout.js';
import type { Cue, SubtitleRules } from '../subtitles/types.js';

/** Altura de referência usada pelo editor para `fontSize` (ver StylePanel). */
const REFERENCE_HEIGHT = 1080;

/** #RRGGBB + opacidade (0-1) → &HAABBGGRR do ASS (alpha invertido: 00 = opaco). */
export function toAssColor(hex: string, opacity = 1): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const rgb = m ? m[1]! : 'ffffff';
  const r = rgb.slice(0, 2);
  const g = rgb.slice(2, 4);
  const b = rgb.slice(4, 6);
  const alpha = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255)
    .toString(16)
    .padStart(2, '0');
  return `&H${alpha}${b}${g}${r}`.toUpperCase();
}

/** Tempo ASS: H:MM:SS.cc (centésimos). */
export function toAssTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** Escapa texto para eventos ASS (chaves iniciam override tags; quebra = \N). */
export function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\u29F5')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

const ALIGNMENT: Record<SubtitleStyle['position'], number> = { bottom: 2, center: 5, top: 8 };

export interface AssOptions {
  width: number;
  height: number;
  style: SubtitleStyle;
  rules: SubtitleRules;
  kind: 'translated' | 'original';
}

/** Gera um arquivo ASS que reproduz o estilo configurado no editor. */
export function toAss(cues: Cue[], opts: AssOptions): string {
  const { style, rules, kind } = opts;
  const width = Math.max(2, Math.round(opts.width));
  const height = Math.max(2, Math.round(opts.height));
  const scale = height / REFERENCE_HEIGHT;
  const fontSize = Math.max(8, Math.round(style.fontSize * scale));
  const marginV = style.position === 'center' ? 0 : Math.round(height * 0.07);
  const marginH = Math.round(width * 0.06);

  // BorderStyle 3 = caixa opaca (fundo), cuja cor vem de OutlineColour no libass.
  const boxed = style.background;
  const borderStyle = boxed ? 3 : 1;
  const outlineColour = boxed ? toAssColor('#000000', style.bgOpacity) : toAssColor(style.outlineColor);
  const outline = boxed ? Math.max(2, Math.round(fontSize * 0.18)) : style.outline ? Math.max(1, Math.round(fontSize * 0.06)) : 0;
  // Com fundo, a sombra do libass viraria uma segunda caixa deslocada.
  const shadow = style.shadow && !boxed ? Math.max(1, Math.round(fontSize * 0.04)) : 0;

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    // 0 = quebra linhas que não cabem na largura (fontes grandes sairiam da tela com 2).
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    [
      'Style: Default', style.fontFamily.replace(/,/g, ' '), fontSize,
      toAssColor(style.color), toAssColor(style.color), outlineColour, toAssColor('#000000', 0.6),
      style.bold ? -1 : 0, 0, 0, 0, 100, 100, 0, 0,
      borderStyle, outline, shadow, ALIGNMENT[style.position], marginH, marginH, marginV, 1,
    ].join(','),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events: string[] = [];
  for (const cue of cues) {
    const raw = kind === 'translated' ? (cue.translatedText || cue.sourceText) : cue.sourceText;
    const text = wrapText(raw, rules);
    if (!text) continue;
    events.push(`Dialogue: 0,${toAssTime(cue.startMs)},${toAssTime(cue.endMs)},Default,,0,0,0,,${escapeAssText(text)}`);
  }
  return [...header, ...events].join('\n') + '\n';
}
