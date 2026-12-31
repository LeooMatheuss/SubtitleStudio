import type { Cue } from '../subtitles/types.js';
import type { TranslationContext, TranslationProvider } from './provider.js';

const WINDOW = 15;
const CONTEXT_LINES = 4;

/** Acima desta fração de legendas sem tradução, o modelo não serve para a tarefa e o job falha. */
const MAX_UNTRANSLATED = 0.2;

interface OllamaChunk { response?: string; error?: string }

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

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
/** Nome do idioma em inglês para o prompt: LLMs seguem "English" melhor do que o código "en". */
function languageName(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Lê a resposta numerada do modelo (índice 1..expected → texto). Linhas ausentes ficam fora do mapa:
 * associá-las por posição deslocaria todas as legendas seguintes.
 */
export function parseNumbered(text: string, expected: number): Map<number, string> {
  const map = new Map<number, string>();
  // Modelos de raciocínio podem emitir o rascunho antes da resposta.
  const answer = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  for (const raw of answer.split('\n')) {
    const m = /^\s*(\d+)\s*[.):-]\s*(.+)$/.exec(raw);
    const n = m ? Number(m[1]) : 0;
    if (m && n >= 1 && n <= expected && !map.has(n)) map.set(n, m[2]!.trim());
  }
  // Com uma única linha pedida não há ambiguidade: aceita a resposta sem numeração.
  if (expected === 1 && !map.size) {
    const lines = answer.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1) map.set(1, lines[0]!);
  }
  return map;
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
    /** Tempo máximo sem receber nada do Ollama (inclui carregar o modelo na 1ª chamada). */
    private readonly timeoutMs = 180_000,
  ) {}

  async translateCues(cues: Cue[], sourceLanguage: string, targetLanguage: string, ctx: TranslationContext): Promise<void> {
    let untranslated = 0;
    for (let i = 0; i < cues.length; i += WINDOW) {
      const end = Math.min(i + WINDOW, cues.length);
      const translated = await this.translateRange(cues, i, end, sourceLanguage, targetLanguage, ctx);
      for (let j = i; j < end; j++) {
        const cue = cues[j]!;
        // Linha omitida pelo modelo: pede de novo, sozinha.
        const text = translated.get(j - i + 1)
          ?? (await this.translateRange(cues, j, j + 1, sourceLanguage, targetLanguage, ctx)).get(1);
        if (text) {
          cue.translatedText = text;
        } else {
          // Mantém o original, mas sinaliza para revisão em vez de passar por tradução.
          cue.translatedText = cue.sourceText;
          cue.lowConfidence = true;
          untranslated++;
        }
      }
      if (untranslated > Math.max(1, cues.length * MAX_UNTRANSLATED)) {
        throw new Error(`O modelo ${this.model} não devolveu a tradução de ${untranslated} legendas. Escolha outro modelo do Ollama nas Configurações.`);
      }
      ctx.onProgress?.(end / cues.length, 'Traduzindo');
    }
  }

  private async translateRange(
    cues: Cue[], start: number, end: number, sourceLanguage: string, targetLanguage: string, ctx: TranslationContext,
  ): Promise<Map<number, string>> {
    if (ctx.signal?.aborted) throw new DOMException('cancelado', 'AbortError');
    const source = languageName(sourceLanguage);
    const target = languageName(targetLanguage);
    const list = (items: Cue[]) => items.map((c) => `- ${oneLine(c.sourceText)}`).join('\n');
    const before = cues.slice(Math.max(0, start - CONTEXT_LINES), start);
    const after = cues.slice(end, end + CONTEXT_LINES);
    const numbered = cues.slice(start, end).map((c, j) => `${j + 1}. ${oneLine(c.sourceText)}`).join('\n');
    const context = [
      before.length ? `Previous lines (context only, do NOT translate):\n${list(before)}` : '',
      after.length ? `Following lines (context only, do NOT translate):\n${list(after)}` : '',
    ].filter(Boolean).join('\n\n');
    const prompt = `You are a professional subtitle translator. Translate the numbered lines from ${source} to ${target}.

Rules:
- Natural ${target}, as spoken in everyday media; keep meaning, tone, questions and punctuation.
- Keep proper names, brand names and technical terms.
- Do NOT add, omit or reorder lines. One output line per input line, same numbering.
- Output ONLY the numbered translated lines.
${context ? `\n${context}\n` : ''}
Lines to translate:
${numbered}`;
    return parseNumbered(await this.generate(prompt, ctx.signal), end - start);
  }

  /**
   * Usa streaming para que o limite valha para a inatividade: em CPU uma janela pode levar minutos
   * e, sem streaming, o fetch do Node aborta em 300 s mesmo com OLLAMA_TIMEOUT_MS maior.
   */
  private async generate(prompt: string, signal?: AbortSignal): Promise<string> {
    const idle = new AbortController();
    let timer = setTimeout(() => idle.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model, prompt, stream: true,
          options: { temperature: 0.2, num_ctx: 4096, num_predict: 1536 },
        }),
        signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal,
      });
      if (!res.ok) throw new OllamaError(this.describeHttpError(res.status, await res.text().catch(() => '')));
      let out = '';
      let buffer = '';
      const read = (line: string) => {
        if (!line.trim()) return;
        const chunk = JSON.parse(line) as OllamaChunk;
        if (chunk.error) throw new OllamaError(`Ollama: ${chunk.error}`);
        out += chunk.response ?? '';
      };
      const decoder = new TextDecoder();
      for await (const bytes of res.body!) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), this.timeoutMs);
        buffer += decoder.decode(bytes, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop()!;
        lines.forEach(read);
      }
      read(buffer);
      return out;
    } catch (err) {
      // Cancelamento do usuário continua sendo AbortError; o resto vira mensagem legível.
      if (signal?.aborted || err instanceof OllamaError) throw err;
      if (idle.signal.aborted) throw new Error(`Ollama não respondeu em ${Math.round(this.timeoutMs / 1000)} s`, { cause: err });
      throw new Error(
        `Não foi possível conectar ao Ollama em ${this.baseUrl}. Inicie o Ollama ou escolha outro motor de tradução nas Configurações e reprocesse.`,
        { cause: err },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private describeHttpError(status: number, body: string): string {
    if (status === 404 && /model/i.test(body)) {
      return `O modelo ${this.model} não está instalado no Ollama. Rode "ollama pull ${this.model}" ou escolha outro nas Configurações.`;
    }
    return `Ollama respondeu ${status}: ${body.slice(0, 300)}`;
  }
}

/** Erro informado pelo próprio Ollama (já legível). */
class OllamaError extends Error {}
