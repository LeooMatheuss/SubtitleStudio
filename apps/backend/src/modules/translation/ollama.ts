import type { Cue } from '../subtitles/types.js';
import type { TranslationContext, TranslationProvider } from './provider.js';

const WINDOW = 15;
const CONTEXT_LINES = 4;

interface OllamaGenerateResponse { response?: string }

export interface OllamaStatus {
  reachable: boolean;
  models: string[];
  /** O modelo configurado já foi baixado no Ollama (`ollama pull`). */
  modelInstalled: boolean;
}

/** Sem tag, o Ollama usa `:latest`. */
const withTag = (name: string) => (name.includes(':') ? name : `${name}:latest`);

/** Consulta rápida ao Ollama (GET /api/tags) para avisar na interface antes de processar. */
export async function probeOllama(baseUrl: string, model: string, timeoutMs = 1500): Promise<OllamaStatus> {
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { reachable: false, models: [], modelInstalled: false };
    const data = (await res.json()) as { models?: { name?: string }[] };
    const models = (data.models ?? []).map((m) => m.name ?? '').filter(Boolean);
    return { reachable: true, models, modelInstalled: models.some((m) => withTag(m) === withTag(model)) };
  } catch {
    return { reachable: false, models: [], modelInstalled: false };
  }
}

/**
 * Tradução local via Ollama (LLM instalada no computador do usuário).
 * Envia janelas de cues numerados com linhas de contexto antes/depois.
 */
export class OllamaTranslationProvider implements TranslationProvider {
  readonly id = 'ollama';

  constructor(
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly timeoutMs = 180_000,
  ) {}

  async translateCues(cues: Cue[], sourceLanguage: string, targetLanguage: string, ctx: TranslationContext): Promise<void> {
    const target = targetLanguage === 'pt-BR' ? 'Brazilian Portuguese' : targetLanguage;
    for (let i = 0; i < cues.length; i += WINDOW) {
      if (ctx.signal?.aborted) throw new DOMException('cancelado', 'AbortError');
      const batch = cues.slice(i, i + WINDOW);
      const before = cues.slice(Math.max(0, i - CONTEXT_LINES), i);
      const after = cues.slice(i + WINDOW, i + WINDOW + CONTEXT_LINES);
      const numbered = batch.map((c, j) => `${j + 1}. ${c.sourceText.trim()}`).join('\n');
      const context = [
        before.length ? `Previous lines (context only, do NOT translate):\n${before.map((c) => `- ${c.sourceText.trim()}`).join('\n')}` : '',
        after.length ? `Following lines (context only, do NOT translate):\n${after.map((c) => `- ${c.sourceText.trim()}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
      const prompt = `You are a professional subtitle translator. Translate the numbered lines from ${sourceLanguage} to ${target}.

Rules:
- Natural ${target}, as spoken in everyday media; keep meaning, tone, questions and punctuation.
- Keep proper names, brand names and technical terms.
- Do NOT add, omit or reorder lines. One output line per input line, same numbering.
- Output ONLY the numbered translated lines.
${context ? `\n${context}\n` : ''}
Lines to translate:
${numbered}`;
      const lines = await this.generate(prompt, ctx.signal);
      const translated = this.parseNumbered(lines, batch.length);
      batch.forEach((cue, j) => {
        cue.translatedText = translated[j]?.trim() || cue.sourceText;
      });
      ctx.onProgress?.(Math.min(1, (i + batch.length) / cues.length), 'Traduzindo');
    }
  }

  private parseNumbered(text: string, expected: number): string[] {
    const out: string[] = [];
    const map = new Map<number, string>();
    for (const raw of text.split('\n')) {
      const m = /^\s*(\d+)[.).:-]\s*(.+)$/.exec(raw.trim());
      if (m) map.set(Number(m[1]), m[2]!.trim());
    }
    if (map.size === expected) {
      for (let i = 1; i <= expected; i++) out.push(map.get(i)!);
      return out;
    }
    // Fallback: se o modelo não numerou, usa as linhas não vazias em ordem.
    const plain = text.split('\n').map((l) => l.replace(/^\s*\d+[.).:-]\s*/, '').trim()).filter(Boolean);
    return plain.length >= expected ? plain.slice(0, expected) : plain.concat(Array(expected - plain.length).fill(''));
  }

  private async generate(prompt: string, signal?: AbortSignal): Promise<string> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt, stream: false, options: { temperature: 0.2, num_predict: 1024 } }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (err) {
      // Cancelamento do usuário continua sendo AbortError; o resto vira mensagem legível.
      if (signal?.aborted) throw err;
      if (timeout.aborted) throw new Error(`Ollama não respondeu em ${Math.round(this.timeoutMs / 1000)} s`, { cause: err });
      throw new Error(`Não foi possível conectar ao Ollama em ${this.baseUrl}. Ele está em execução?`, { cause: err });
    }
    if (!res.ok) throw new Error(`Ollama respondeu ${res.status}: ${await res.text().catch(() => '')}`);
    const data = (await res.json()) as OllamaGenerateResponse;
    return data.response ?? '';
  }
}
