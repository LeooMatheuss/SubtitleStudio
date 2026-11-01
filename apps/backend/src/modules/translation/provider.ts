import type { Cue } from '../subtitles/types.js';

export interface TranslationContext {
  signal?: AbortSignal;
  onProgress?: (fraction: number, message: string) => void;
}

/**
 * Provedor de tradução: recebe os cues (agrupáveis em frases para contexto)
 * e preenche `translatedText` preservando os timestamps.
 * Novos provedores (APIs externas, outros modelos) implementam esta interface.
 */
export interface TranslationProvider {
  readonly id: string;
  translateCues(cues: Cue[], sourceLanguage: string, targetLanguage: string, ctx: TranslationContext): Promise<void>;
}
