import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const newId = () => randomUUID();
export const isValidId = (id: string) => UUID_RE.test(id);

export function assertValidId(id: string): string {
  if (!isValidId(id)) throw new AppError(400, 'invalid_id', 'Identificador inválido');
  return id;
}

/** Resolve `segments` dentro de `base`, recusando qualquer caminho que escape do diretório. */
export function safeJoin(base: string, ...segments: string[]): string {
  const root = path.resolve(base);
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new AppError(400, 'path_traversal', 'Caminho inválido');
  }
  return target;
}

/** Extensão em minúsculas, apenas a parte final e sem caracteres estranhos. */
export function safeExtension(filename: string): string {
  const ext = path.extname(path.basename(filename)).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '';
}

/** Nome exibível/seguro para downloads: remove separadores, controles e reservados. */
export function sanitizeDisplayName(filename: string, fallback = 'arquivo'): string {
  const base = path.basename(filename.replace(/\\/g, '/'));
  const cleaned = base
    .normalize('NFC')
    // oxlint-disable-next-line no-control-regex -- remover caracteres de controle é o objetivo
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 200);
  return cleaned || fallback;
}

export function stripExtension(filename: string): string {
  const ext = path.extname(filename);
  return ext ? filename.slice(0, -ext.length) : filename;
}
