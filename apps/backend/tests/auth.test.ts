import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app.js';
import {
  LoginRateLimiter, SessionSigner, assertSafeBinding, isLoopbackHost, readCookie,
} from '../src/modules/auth/session.js';
import { loadConfig } from '../src/config/env.js';

const PASSWORD = 'senha-de-teste-123';
const SECRET = 'x'.repeat(40);

const cookieFrom = (setCookie: string | string[] | undefined) => {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return raw?.split(';')[0] ?? '';
};

describe('autenticação por senha única', () => {
  let t: TestApp | undefined;
  afterEach(async () => { await t?.close(); t = undefined; });

  it('sem APP_PASSWORD o login fica desligado e a API responde normalmente', async () => {
    t = createTestApp();
    expect((await t.call({ method: 'GET', url: '/api/auth/status' })).json()).toEqual({ enabled: false, authenticated: true });
    expect((await t.call({ method: 'GET', url: '/api/projects' })).statusCode).toBe(200);
  });

  describe('com APP_PASSWORD', () => {
    const make = () => createTestApp({ APP_PASSWORD: PASSWORD, SESSION_SECRET: SECRET });

    it('bloqueia a API sem sessão, mas deixa health e status públicos', async () => {
      t = make();
      const res = await t.call({ method: 'GET', url: '/api/projects' });
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toBe('unauthorized');
      expect((await t.call({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
      expect((await t.call({ method: 'GET', url: '/api/auth/status' })).json()).toEqual({ enabled: true, authenticated: false });
      // Mídia e downloads também exigem sessão.
      expect((await t.call({ method: 'GET', url: '/api/projects/00000000-0000-4000-8000-000000000001/media' })).statusCode).toBe(401);
    });

    it('senha errada → 401; senha certa → cookie HttpOnly/SameSite que libera a API', async () => {
      t = make();
      const wrong = await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: 'errada' } });
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json().error).toBe('invalid_password');
      expect(wrong.headers['set-cookie']).toBeUndefined();

      const ok = await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: PASSWORD } });
      expect(ok.statusCode).toBe(200);
      const setCookie = String(ok.headers['set-cookie']);
      expect(setCookie).toMatch(/HttpOnly/);
      expect(setCookie).toMatch(/SameSite=Strict/);
      expect(setCookie).not.toMatch(/Secure/);
      const cookie = cookieFrom(ok.headers['set-cookie']);
      expect((await t.call({ method: 'GET', url: '/api/projects', headers: { cookie } })).statusCode).toBe(200);
      expect((await t.call({ method: 'GET', url: '/api/auth/status', headers: { cookie } })).json().authenticated).toBe(true);
    });

    it('cookie adulterado ou de outra senha não vale', async () => {
      t = make();
      const ok = await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: PASSWORD } });
      const cookie = cookieFrom(ok.headers['set-cookie']);
      const tampered = cookie.replace(/v1\.\d+/, 'v1.99999999999999');
      expect((await t.call({ method: 'GET', url: '/api/projects', headers: { cookie: tampered } })).statusCode).toBe(401);
      await t.close();
      t = createTestApp({ APP_PASSWORD: 'outra-senha-diferente', SESSION_SECRET: SECRET });
      expect((await t.call({ method: 'GET', url: '/api/projects', headers: { cookie } })).statusCode).toBe(401);
    });

    it('logout expira o cookie', async () => {
      t = make();
      const res = await t.call({ method: 'POST', url: '/api/auth/logout' });
      expect(String(res.headers['set-cookie'])).toMatch(/ss_session=; .*Max-Age=0/);
    });

    it('5 senhas erradas bloqueiam novas tentativas do mesmo IP (429), inclusive a correta', async () => {
      t = make();
      for (let i = 0; i < 5; i++) await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: `errada${i}` } });
      const blocked = await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: PASSWORD } });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error).toBe('too_many_attempts');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('COOKIE_SECURE marca o cookie como Secure', async () => {
      t = createTestApp({ APP_PASSWORD: PASSWORD, SESSION_SECRET: SECRET, COOKIE_SECURE: 'true' });
      const ok = await t.call({ method: 'POST', url: '/api/auth/login', payload: { password: PASSWORD } });
      expect(String(ok.headers['set-cookie'])).toMatch(/; Secure/);
    });

    it('sem SESSION_SECRET gera um segredo persistido com permissão 600', async () => {
      t = createTestApp({ APP_PASSWORD: PASSWORD });
      const file = path.join(t.config.paths.storage, '.session-secret');
      expect(fs.readFileSync(file, 'utf8')).toMatch(/^[0-9a-f]{64}$/);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    });
  });

  it('cabeçalhos de segurança em respostas da API', async () => {
    t = createTestApp();
    const res = await t.call({ method: 'GET', url: '/api/health' });
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });
});

describe('peças da autenticação', () => {
  it('assertSafeBinding: rede sem senha não inicia; local ou com senha inicia', () => {
    const cfg = (env: Record<string, string>) => loadConfig({ STORAGE_DIR: '/tmp/ss-unused', ...env });
    expect(() => assertSafeBinding(cfg({ HOST: '0.0.0.0' }))).toThrow(/APP_PASSWORD/);
    expect(() => assertSafeBinding(cfg({ HOST: '192.168.0.10' }))).toThrow(/APP_PASSWORD/);
    expect(() => assertSafeBinding(cfg({ HOST: '127.0.0.1' }))).not.toThrow();
    expect(() => assertSafeBinding(cfg({ HOST: '0.0.0.0', APP_PASSWORD: PASSWORD }))).not.toThrow();
  });

  it('APP_PASSWORD curta é recusada na configuração', () => {
    expect(() => loadConfig({ APP_PASSWORD: 'curta' })).toThrow(/12 caracteres/);
  });

  it('isLoopbackHost', () => {
    for (const h of ['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]']) expect(isLoopbackHost(h)).toBe(true);
    for (const h of ['0.0.0.0', '::', '192.168.1.5', 'exemplo.com']) expect(isLoopbackHost(h)).toBe(false);
  });

  it('SessionSigner expira tokens', () => {
    const s = new SessionSigner(SECRET, PASSWORD, 1000);
    const { token } = s.issue(10_000);
    expect(s.verify(token, 10_500)).toBe(true);
    expect(s.verify(token, 11_001)).toBe(false);
    expect(s.verify('lixo')).toBe(false);
  });

  it('LoginRateLimiter libera depois da janela', () => {
    const l = new LoginRateLimiter(2, 1000);
    l.fail('a', 0); l.fail('a', 10);
    expect(l.blockedFor('a', 20)).toBeGreaterThan(0);
    expect(l.blockedFor('b', 20)).toBe(0);
    expect(l.blockedFor('a', 1011)).toBe(0);
  });

  it('readCookie', () => {
    expect(readCookie('a=1; ss_session=v1.2.x; b=3', 'ss_session')).toBe('v1.2.x');
    expect(readCookie(undefined, 'ss_session')).toBeUndefined();
  });
});
