import { useState } from 'react';
import { Replace } from 'lucide-react';

interface Props {
  onReplace: (opts: { find: string; replace: string; field: 'sourceText' | 'translatedText'; caseSensitive: boolean; wholeWord: boolean }) => void;
  count?: number | null;
}

export function SearchReplace({ onReplace, count }: Props) {
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [field, setField] = useState<'sourceText' | 'translatedText'>('translatedText');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const input = 'rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-600';

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line-soft bg-surface-1 px-3 py-2">
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Buscar…" className={`${input} w-40`} />
      <input value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Substituir por…" className={`${input} w-40`} />
      <select value={field} onChange={(e) => setField(e.target.value as never)} className={input}>
        <option value="translatedText">na tradução</option>
        <option value="sourceText">no original</option>
      </select>
      <label className="flex items-center gap-1 text-[11px] text-zinc-500">
        <input type="checkbox" className="accent-accent" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Maiúsc./minúsc.
      </label>
      <label className="flex items-center gap-1 text-[11px] text-zinc-500">
        <input type="checkbox" className="accent-accent" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /> Palavra inteira
      </label>
      <button
        onClick={() => find && onReplace({ find, replace, field, caseSensitive, wholeWord })}
        disabled={!find}
        className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs text-zinc-300 hover:border-accent/50 hover:text-accent disabled:opacity-40"
      >
        <Replace size={13} /> Substituir tudo
      </button>
      {count != null && <span className="text-[11px] text-emerald-400">{count} legenda(s) alterada(s)</span>}
    </div>
  );
}
