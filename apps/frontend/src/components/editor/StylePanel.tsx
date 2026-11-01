import type { SubtitleStyle } from '../../types';

export const STYLE_PRESETS: Record<string, Partial<SubtitleStyle>> = {
  'Clássico': { fontFamily: 'Arial', fontSize: 48, color: '#ffffff', bold: false, outline: true, outlineColor: '#000000', shadow: true, background: false, bgOpacity: 0.6, position: 'bottom' },
  'Cinematográfico': { fontFamily: 'Georgia', fontSize: 44, color: '#f5f5f0', bold: false, outline: true, outlineColor: '#000000', shadow: true, background: false, bgOpacity: 0.6, position: 'bottom' },
  'Minimalista': { fontFamily: 'Inter', fontSize: 40, color: '#ffffff', bold: false, outline: false, outlineColor: '#000000', shadow: false, background: false, bgOpacity: 0.6, position: 'bottom' },
  'YouTube': { fontFamily: 'Roboto', fontSize: 50, color: '#ffffff', bold: false, outline: false, outlineColor: '#000000', shadow: false, background: true, bgOpacity: 0.75, position: 'bottom' },
  'Shorts/Reels': { fontFamily: 'Montserrat', fontSize: 62, color: '#ffffff', bold: true, outline: true, outlineColor: '#000000', shadow: true, background: false, bgOpacity: 0.6, position: 'center' },
  'Destaque': { fontFamily: 'Montserrat', fontSize: 56, color: '#facc15', bold: true, outline: true, outlineColor: '#000000', shadow: true, background: false, bgOpacity: 0.6, position: 'bottom' },
};

const FONTS = ['Arial', 'Roboto', 'Inter', 'Montserrat', 'Georgia', 'Verdana', 'Courier New'];
const inputCls = 'w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-sm text-zinc-200';
const check = 'accent-accent';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs text-zinc-400">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

export function StylePanel({ style, onChange }: { style: SubtitleStyle; onChange: (patch: Partial<SubtitleStyle>) => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-line-soft bg-surface-1 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-zinc-300">Aparência da legenda</h3>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Object.keys(STYLE_PRESETS).map((name) => (
          <button
            key={name}
            onClick={() => onChange(STYLE_PRESETS[name]!)}
            className="rounded-full border border-line px-2.5 py-1 text-[11px] text-zinc-400 hover:border-accent/50 hover:text-accent"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Row label="Fonte">
          <select className={inputCls} value={style.fontFamily} onChange={(e) => onChange({ fontFamily: e.target.value })}>
            {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </Row>
        <Row label={`Tamanho (${style.fontSize})`}>
          <input type="range" min={20} max={90} value={style.fontSize} onChange={(e) => onChange({ fontSize: Number(e.target.value) })} className="w-full accent-accent" />
        </Row>
        <Row label="Cor">
          <input type="color" value={style.color} onChange={(e) => onChange({ color: e.target.value })} className="h-8 w-full cursor-pointer rounded border border-line bg-surface-2" />
        </Row>
        <Row label="Contorno">
          <input type="color" value={style.outlineColor} onChange={(e) => onChange({ outlineColor: e.target.value })} className="h-8 w-full cursor-pointer rounded border border-line bg-surface-2" />
        </Row>
        <Row label="Posição">
          <select className={inputCls} value={style.position} onChange={(e) => onChange({ position: e.target.value as SubtitleStyle['position'] })}>
            <option value="bottom">Inferior</option>
            <option value="top">Superior</option>
            <option value="center">Centro</option>
          </select>
        </Row>
        <Row label={`Fundo (${Math.round(style.bgOpacity * 100)}%)`}>
          <input type="range" min={0} max={1} step={0.05} value={style.bgOpacity} onChange={(e) => onChange({ bgOpacity: Number(e.target.value) })} className="w-full accent-accent" />
        </Row>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs text-zinc-400">
        <label className="flex items-center gap-1.5"><input type="checkbox" className={check} checked={style.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Negrito</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" className={check} checked={style.outline} onChange={(e) => onChange({ outline: e.target.checked })} /> Contorno</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" className={check} checked={style.shadow} onChange={(e) => onChange({ shadow: e.target.checked })} /> Sombra</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" className={check} checked={style.background} onChange={(e) => onChange({ background: e.target.checked })} /> Fundo</label>
      </div>
    </div>
  );
}
