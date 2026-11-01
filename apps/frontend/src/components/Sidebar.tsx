import { NavLink } from 'react-router-dom';
import {
  Clapperboard, Cpu, FolderOpen, LayoutDashboard, ListVideo, PlusCircle, Settings,
} from 'lucide-react';

const ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/novo', label: 'Novo projeto', icon: PlusCircle },
  { to: '/fila', label: 'Fila de processamento', icon: ListVideo },
  { to: '/projetos', label: 'Meus projetos', icon: FolderOpen },
  { to: '/modelos', label: 'Modelos de IA', icon: Cpu },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
];

export function Sidebar() {
  return (
    <aside className="flex h-full w-16 shrink-0 flex-col border-r border-line-soft bg-surface-1 md:w-60">
      <div className="flex items-center gap-3 px-4 py-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Clapperboard size={20} />
        </div>
        <div className="hidden md:block">
          <div className="text-sm font-semibold text-zinc-100">Subtitle Studio</div>
          <div className="text-[11px] text-zinc-500">Legendagem automática local</div>
        </div>
      </div>
      <nav className="mt-2 flex flex-col gap-1 px-2">
        {ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={label}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                isActive ? 'bg-accent/15 text-accent' : 'text-zinc-400 hover:bg-surface-3 hover:text-zinc-200'
              }`
            }
          >
            <Icon size={18} className="shrink-0" />
            <span className="hidden truncate md:inline">{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto px-4 py-4 text-[11px] text-zinc-600 hidden md:block">
        Processamento 100% local
      </div>
    </aside>
  );
}
