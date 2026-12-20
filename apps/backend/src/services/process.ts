import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import type { FastifyBaseLogger } from 'fastify';

export interface RunOptions {
  args: string[];
  stdin?: string;
  /** Diretório de trabalho do processo (permite referenciar arquivos por nome relativo). */
  cwd?: string;
  signal?: AbortSignal;
  /** Linhas emitidas no stdout, para protocolos JSON Lines. */
  onStdoutLine?: (line: string) => void;
  maxStdoutLines?: number;
}

export interface RunResult {
  code: number;
  stderrTail: string;
}

const STDERR_TAIL_LEN = 8192;

/** Executa um binário com argumentos fixos (nunca interpola shell). */
export async function runProcess(
  bin: string,
  opts: RunOptions,
  log: FastifyBaseLogger,
): Promise<RunResult> {
  const child: ChildProcess = spawn(bin, opts.args, {
    stdio: [opts.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    cwd: opts.cwd,
    windowsHide: true,
  });
  const stderrChunks: string[] = [];
  let stderrLen = 0;
  child.stderr!.on('data', (d: Buffer) => {
    const s = d.toString('utf8');
    stderrLen += s.length;
    stderrChunks.push(s);
    if (stderrLen > STDERR_TAIL_LEN) {
      stderrChunks.splice(0, stderrChunks.length - 2);
    }
  });
  if (opts.onStdoutLine) {
    let buf = '';
    let lines = 0;
    const maxLines = opts.maxStdoutLines ?? 100_000;
    child.stdout!.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0 && lines < maxLines) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        lines++;
        if (line) opts.onStdoutLine!(line);
      }
      if (lines >= maxLines) buf = '';
    });
    child.stdout!.on('end', () => {
      const line = buf.trim();
      if (line && lines < maxLines) opts.onStdoutLine!(line);
    });
  } else {
    child.stdout!.resume();
  }
  const onAbort = () => child.kill('SIGKILL');
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    if (opts.stdin !== undefined) {
      child.stdin!.end(opts.stdin);
    }
    const [code] = (await once(child, 'exit')) as [number | null];
    if (opts.signal?.aborted) {
      const err = new Error('Operação cancelada');
      err.name = 'AbortError';
      throw err;
    }
    return { code: code ?? -1, stderrTail: stderrChunks.join('').slice(-STDERR_TAIL_LEN) };
  } catch (err) {
    if (!child.killed) child.kill('SIGKILL');
    throw err;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
    log.debug({ bin }, 'processo finalizado');
  }
}

/**
 * Inicia um programa desanexado, sem esperar o término (ex.: `xdg-open`).
 * Retorna false se o binário não pôde ser iniciado. Nunca usa shell.
 */
export function launchDetached(bin: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { detached: true, stdio: 'ignore', windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    child.once('error', () => resolve(false));
    child.once('spawn', () => {
      child.unref();
      resolve(true);
    });
  });
}
