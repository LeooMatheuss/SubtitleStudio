import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthGate, useAuth } from '../src/components/AuthGate';
import { api } from '../src/services/api';

/** fetch falso: responde por rota; registra as chamadas. */
function mockServer(routes: Record<string, (init?: RequestInit) => { status: number; body: unknown }>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const handler = routes[url];
    if (!handler) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    const { status, body } = handler(init);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function Protected() {
  const { enabled, logout } = useAuth();
  return (
    <div>
      <p>Área protegida</p>
      {enabled && <button onClick={() => void logout()}>Sair</button>}
    </div>
  );
}

const renderGate = () => render(<AuthGate><Protected /></AuthGate>);

afterEach(() => vi.unstubAllGlobals());

describe('AuthGate', () => {
  it('login desligado no servidor: mostra o app direto, sem botão Sair', async () => {
    mockServer({ '/api/auth/status': () => ({ status: 200, body: { enabled: false, authenticated: true } }) });
    renderGate();
    expect(await screen.findByText('Área protegida')).toBeTruthy();
    expect(screen.queryByText('Sair')).toBeNull();
  });

  it('pede a senha, mostra erro de senha incorreta e entra com a correta', async () => {
    let authenticated = false;
    const fetchMock = mockServer({
      '/api/auth/status': () => ({ status: 200, body: { enabled: true, authenticated } }),
      '/api/auth/login': (init) => {
        const { password } = JSON.parse(String(init?.body)) as { password: string };
        if (password !== 'senha-correta-123') return { status: 401, body: { error: 'invalid_password', message: 'Senha incorreta' } };
        authenticated = true;
        return { status: 200, body: { ok: true } };
      },
    });
    const user = userEvent.setup();
    renderGate();
    const field = await screen.findByLabelText('Senha de acesso');
    expect(screen.queryByText('Área protegida')).toBeNull();

    await user.type(field, 'errada');
    await user.click(screen.getByRole('button', { name: /Entrar/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Senha incorreta');

    await user.clear(field);
    await user.type(field, 'senha-correta-123{Enter}');
    expect(await screen.findByText('Área protegida')).toBeTruthy();
    expect(screen.getByText('Sair')).toBeTruthy();
    const loginCalls = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/login');
    expect(loginCalls).toHaveLength(2);
  });

  it('sessão expirada (401 em qualquer chamada) volta para a tela de login', async () => {
    mockServer({
      '/api/auth/status': () => ({ status: 200, body: { enabled: true, authenticated: true } }),
      '/api/system/info': () => ({ status: 401, body: { error: 'unauthorized', message: 'Faça login para continuar' } }),
    });
    renderGate();
    await screen.findByText('Área protegida');
    await act(async () => { await api.systemInfo().catch(() => {}); });
    expect(await screen.findByLabelText('Senha de acesso')).toBeTruthy();
  });

  it('Sair chama o logout e volta para a tela de login', async () => {
    const fetchMock = mockServer({
      '/api/auth/status': () => ({ status: 200, body: { enabled: true, authenticated: true } }),
      '/api/auth/logout': () => ({ status: 200, body: { ok: true } }),
    });
    const user = userEvent.setup();
    renderGate();
    await user.click(await screen.findByText('Sair'));
    expect(await screen.findByLabelText('Senha de acesso')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/auth/logout')).toBe(true);
  });

  it('servidor fora do ar: mostra aviso e permite tentar de novo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    renderGate();
    expect(await screen.findByText(/Não foi possível conectar/)).toBeTruthy();
    mockServer({ '/api/auth/status': () => ({ status: 200, body: { enabled: false, authenticated: true } }) });
    await userEvent.setup().click(screen.getByText('Tentar novamente'));
    expect(await screen.findByText('Área protegida')).toBeTruthy();
  });
});
