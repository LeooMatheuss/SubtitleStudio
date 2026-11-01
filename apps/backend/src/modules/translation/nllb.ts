import type { WorkerClient } from '../transcription/client.js';
import { distributeTranslation, groupIntoUnits } from '../subtitles/sentences.js';
import type { Cue } from '../subtitles/types.js';
import type { TranslationContext, TranslationProvider } from './provider.js';

/**
 * Tradução local via NLLB-200 (CTranslate2) no worker Python.
 * Os cues são agrupados em frases completas antes de traduzir e o resultado
 * é redistribuído proporcionalmente — contexto preservado, timestamps intactos.
 */
export class NllbTranslationProvider implements TranslationProvider {
  readonly id = 'nllb';

  constructor(private readonly worker: WorkerClient) {}

  async translateCues(cues: Cue[], sourceLanguage: string, targetLanguage: string, ctx: TranslationContext): Promise<void> {
    const units = groupIntoUnits(cues);
    const texts = units.map((u) => u.map((c) => c.sourceText.trim()).join(' ').replace(/\s+/g, ' '));
    const { translations } = await this.worker.translate(
      texts,
      sourceLanguage,
      targetLanguage,
      ctx.signal,
      ctx.onProgress ?? (() => {}),
    );
    if (!translations || translations.length !== units.length) {
      throw new Error(`Tradução retornou ${translations?.length ?? 0} itens para ${units.length} frases`);
    }
    units.forEach((unit, i) => distributeTranslation(unit, translations[i]!));
  }
}
