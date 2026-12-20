import { z } from 'zod';

/** Código de idioma aceito: ISO 639-1/639-3 com região opcional (ex.: `en`, `yue`, `pt-BR`). */
export const LANGUAGE_CODE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

export const languageCodeSchema = z.string().regex(LANGUAGE_CODE_RE, 'Código de idioma inválido');
/** Idioma de origem: um código ou `auto` (detecção pelo Whisper). */
export const sourceLanguageSchema = z.union([z.literal('auto'), languageCodeSchema]);

export const isLanguageCode = (code: string | null | undefined): code is string =>
  typeof code === 'string' && LANGUAGE_CODE_RE.test(code);

/**
 * Código seguro para compor nomes de arquivo. Valores persistidos ou vindos do worker
 * que não passam na lista branca viram `und` (indeterminado, ISO 639-2).
 */
export const fileLanguage = (code: string | null | undefined): string => (isLanguageCode(code) ? code : 'und');
