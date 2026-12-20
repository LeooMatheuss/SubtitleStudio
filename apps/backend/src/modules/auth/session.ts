import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../../config/env.js';

export const SESSION_COOKIE = 'ss_session';

/** Endereços em que o servidor só é alcançável pela própria máquina. */
export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

/**
 * Falha fechada: escutar na rede sem senha exporia todos os projetos sem autenticação.
 * Chamada antes do listen (src/index.ts).
 */
export function assertSafeBinding(config: Pick<AppConfig, 'host' | 'auth'>): void {
  if (!isLoopbackHost(config.host) && !config.auth.password) {
    throw new Error(
      `HOST=${config.host} expõe o servidor na rede. Defina APP_PASSWORD (12+ caracteres) ou use HOST=127.0.0.1.`,
    );
  }
}

/** Usa SESSION_SECRET ou gera um segredo aleatório persistido (permissão 600) no armazenamento. */
export function resolveSessionSecret(config: Pick<AppConfig, 'auth' | 'paths'>): string {
  if (config.auth.sessionSecret) return config.auth.sessionSecret;
  const file = path.join(config.paths.storage, '.session-secret');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch { /* ainda não existe */ }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(config.paths.storage, { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest();

/** Comparação em tempo constante (os hashes têm sempre o mesmo tamanho). */
export function passwordMatches(given: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256(given), sha256(expected));
}

/**
 * Token sem estado: `v1.<expiraEmMs>.<hmac>`. A chave do HMAC inclui a senha, então
 * trocar APP_PASSWORD invalida todas as sessões existentes.
 */
export class SessionSigner {
  private readonly key: Buffer;

  constructor(secret: string, password: string, private readonly ttlMs: number) {
    this.key = crypto.createHmac('sha256', secret).update(`pwd:${password}`).digest();
  }

  issue(now = Date.now()): { token: string; maxAgeSec: number } {
    const payload = `v1.${now + this.ttlMs}`;
    return { token: `${payload}.${this.mac(payload)}`, maxAgeSec: Math.floor(this.ttlMs / 1000) };
  }

  verify(token: string | undefined, now = Date.now()): boolean {
    if (!token) return false;
    const m = /^(v1\.(\d{1,16}))\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!m) return false;
    const expected = Buffer.from(this.mac(m[1]!));
    const given = Buffer.from(m[3]!);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return false;
    return Number(m[2]) > now;
  }

  private mac(payload: string): string {
    return crypto.createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function sessionCookie(value: string, maxAgeSec: number, secure: boolean): string {
  return [`${SESSION_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`, ...(secure ? ['Secure'] : [])].join('; ');
}

/** Limita tentativas de login erradas por IP (janela deslizante simples, em memória). */
export class LoginRateLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(private readonly maxFailures = 5, private readonly windowMs = 15 * 60_000) {}

  private recent(ip: string, now: number): number[] {
    const list = (this.failures.get(ip) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.failures.set(ip, list); else this.failures.delete(ip);
    return list;
  }

  /** Segundos até poder tentar de novo, ou 0 se liberado. */
  blockedFor(ip: string, now = Date.now()): number {
    const list = this.recent(ip, now);
    return list.length >= this.maxFailures ? Math.ceil((list[0]! + this.windowMs - now) / 1000) : 0;
  }

  fail(ip: string, now = Date.now()): void {
    this.failures.set(ip, [...this.recent(ip, now), now]);
  }

  reset(ip: string): void {
    this.failures.delete(ip);
  }
}
