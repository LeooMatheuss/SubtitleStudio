import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Clapperboard, Lock } from 'lucide-react';
import { api, UNAUTHORIZED_EVENT } from '../services/api';

interface AuthInfo {
  /** Login ligado no servidor (APP_PASSWORD definida). */
  enabled: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthInfo>({ enabled: false, logout: async () => {} });
export const useAuth = () => useContext(AuthContext);

type State = 'loading' | 'login' | 'ready' | 'offline';

/** Mostra a tela de login quando o servidor exige senha e não há sessão válida. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>('loading');
  const [enabled, setEnabled] = useState(false);

  // Consulta o servidor; o estado só muda quando a resposta chega (nunca de forma síncrona).
  const check = useCallback(() => api.authStatus().then(
    (s) => {
      setEnabled(s.enabled);
      setState(s.authenticated ? 'ready' : 'login');
    },
    () => setState('offline'),
  ), []);

  useEffect(() => {
    const onUnauthorized = () => setState('login');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  useEffect(() => {
    // Verificação inicial: sincroniza com o servidor (sistema externo).
    void check();
  }, [check]);

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setState('login');
  }, []);

  if (state === 'loading') return null;
  if (state === 'offline') {
    return (
      <Centered>
        <p className="text-sm text-zinc-400">Não foi possível conectar ao servidor do Subtitle Studio.</p>
        <button onClick={() => void check()} className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90">
          Tentar novamente
        </button>
      </Centered>
    );
  }
  if (state === 'login') return <LoginForm onSuccess={check} />;
  return <AuthContext.Provider value={{ enabled, logout }}>{children}</AuthContext.Provider>;
}

function LoginForm({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Centered>
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-xs space-y-3 text-left">
        <label className="block text-xs text-zinc-400" htmlFor="ss-password">Senha de acesso</label>
        <input
          id="ss-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-zinc-100 focus:border-accent focus:outline-none"
        />
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={!password || busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent/90 disabled:opacity-40"
        >
          <Lock size={14} /> {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/15 text-accent"><Clapperboard size={22} /></div>
        <span className="text-lg font-semibold text-zinc-100">Subtitle Studio</span>
      </div>
      {children}
    </div>
  );
}
