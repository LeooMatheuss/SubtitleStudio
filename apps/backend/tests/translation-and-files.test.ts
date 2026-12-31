import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { OllamaTranslationProvider, parseNumbered } from '../src/modules/translation/ollama.js';
import { writeProjectSubtitles } from '../src/modules/export/subtitle-files.js';
import { fileLanguage, isLanguageCode } from '../src/utils/languages.js';
import { DEFAULT_RULES, type Cue } from '../src/modules/subtitles/types.js';

const cue = (translatedText = ''): Cue => ({ startMs: 0, endMs: 1500, sourceText: 'Hello.', translatedText, confidence: 0.9, lowConfidence: false });

describe('Ollama (ENG-008)', () => {
  let server: http.Server | undefined;
  afterEach(() => new Promise<void>((r) => { server?.closeAllConnections(); if (server) server.close(() => r()); else r(); }));

  const hangingServer = async () => {
    server = http.createServer(() => { /* nunca responde */ });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  it('falha com mensagem legível quando o Ollama não responde a tempo', async () => {
    const provider = new OllamaTranslationProvider(await hangingServer(), 'm', 150);
    await expect(provider.translateCues([cue()], 'en', 'pt-BR', {})).rejects.toThrow(/não respondeu/);
  });

  it('cancelamento do usuário continua sendo AbortError', async () => {
    const provider = new OllamaTranslationProvider(await hangingServer(), 'm', 10_000);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await expect(provider.translateCues([cue()], 'en', 'pt-BR', { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('Ollama fora do ar gera mensagem de conexão', async () => {
    const provider = new OllamaTranslationProvider('http://127.0.0.1:9', 'm', 2000);
    await expect(provider.translateCues([cue()], 'en', 'pt-BR', {})).rejects.toThrow(/Não foi possível conectar/);
  });

  /** Ollama simulado: `reply` recebe o prompt e devolve o texto, enviado em streaming (NDJSON). */
  const fakeOllama = async (reply: (prompt: string) => string, chunkDelayMs = 0) => {
    const prompts: string[] = [];
    server = http.createServer(async (req, res) => {
      let body = '';
      for await (const c of req) body += c;
      const { prompt } = JSON.parse(body) as { prompt: string };
      prompts.push(prompt);
      const text = reply(prompt);
      for (let i = 0; i < text.length; i += 7) {
        if (chunkDelayMs) await new Promise((r) => setTimeout(r, chunkDelayMs));
        res.write(`${JSON.stringify({ response: text.slice(i, i + 7), done: false })}\n`);
      }
      res.end(JSON.stringify({ response: '', done: true }));
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, prompts };
  };
  const requested = (prompt: string) => prompt.split('Lines to translate:\n')[1]!.split('\n');
  const makeCues = (n: number) => Array.from({ length: n }, (_, i) => ({ ...cue(), sourceText: `Line ${i}` }));

  it('traduz em janelas e informa o nome dos idiomas ao modelo', async () => {
    const { url, prompts } = await fakeOllama((p) => requested(p).map((l) => l.replace('Line', 'Ação')).join('\n'));
    const cues = makeCues(20);
    await new OllamaTranslationProvider(url, 'm').translateCues(cues, 'en', 'pt-BR', {});
    expect(cues.map((c) => c.translatedText)).toEqual(cues.map((_, i) => `Ação ${i}`));
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain('from English to Brazilian Portuguese');
  });

  it('linha omitida é pedida de novo sem deslocar as demais', async () => {
    const { url, prompts } = await fakeOllama((p) => {
      const lines = requested(p);
      return lines.filter((_, i) => lines.length === 1 || i !== 1).map((l) => l.replace('Line', 'Linha')).join('\n');
    });
    const cues = makeCues(4);
    await new OllamaTranslationProvider(url, 'm').translateCues(cues, 'en', 'pt-BR', {});
    expect(cues.map((c) => c.translatedText)).toEqual(['Linha 0', 'Linha 1', 'Linha 2', 'Linha 3']);
    expect(prompts).toHaveLength(2);
  });

  it('linha que continua sem tradução é sinalizada; modelo que não traduz falha', async () => {
    const { url } = await fakeOllama((p) => requested(p).filter((l) => !l.endsWith('Line 1')).map((l) => l.replace('Line', 'Linha')).join('\n'));
    const cues = makeCues(4);
    await new OllamaTranslationProvider(url, 'm').translateCues(cues, 'en', 'pt-BR', {});
    expect(cues.map((c) => c.lowConfidence)).toEqual([false, true, false, false]);
    await new Promise<void>((r) => server!.close(() => r()));

    const bad = await fakeOllama(() => '');
    await expect(new OllamaTranslationProvider(bad.url, 'm').translateCues(makeCues(4), 'en', 'pt-BR', {}))
      .rejects.toThrow(/não devolveu a tradução/);
  });

  it('o limite de tempo vale para inatividade, não para a duração total', async () => {
    const { url } = await fakeOllama(() => '1. Uma resposta bem longa, gerada aos poucos pelo modelo na CPU.', 40);
    const c = cue();
    await new OllamaTranslationProvider(url, 'm', 200).translateCues([c], 'en', 'pt-BR', {});
    expect(c.translatedText).toMatch(/^Uma resposta.*CPU\.$/);
  });

  it('modelo não instalado indica o comando ollama pull', async () => {
    server = http.createServer((_req, res) => { res.statusCode = 404; res.end('{"error":"model \'m\' not found"}'); });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await expect(new OllamaTranslationProvider(url, 'm').translateCues([cue()], 'en', 'pt-BR', {})).rejects.toThrow(/ollama pull m/);
  });

  it('parseNumbered ignora raciocínio e números fora do intervalo', () => {
    expect([...parseNumbered('<think>\n1. rascunho\n</think>\n1. Olá\n2) Tchau\n9. extra', 2)]).toEqual([[1, 'Olá'], [2, 'Tchau']]);
    expect(parseNumbered('Olá\nTchau', 2).size).toBe(0);
    expect(parseNumbered('Olá', 1).get(1)).toBe('Olá');
  });
});

describe('idiomas e arquivos de legenda (SEC-001)', () => {
  it('lista branca de códigos', () => {
    for (const ok of ['en', 'pt-BR', 'yue']) expect(isLanguageCode(ok), ok).toBe(true);
    for (const bad of ['', 'auto', '../x', 'pt_BR', 'EN', 'pt-br', 'a/b']) expect(isLanguageCode(bad), bad).toBe(false);
    expect(fileLanguage('../../x')).toBe('und');
    expect(fileLanguage(null)).toBe('und');
  });

  it('writeProjectSubtitles grava só dentro do diretório', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-subs-'));
    try {
      const written = writeProjectSubtitles(dir, { name: 'video', targetLanguage: 'pt-BR' }, [cue('Olá.')], DEFAULT_RULES, 'en');
      expect(written).toEqual(['video.pt-BR.srt', 'video.pt-BR.vtt', 'video.en.srt']);
      expect(writeProjectSubtitles(dir, { name: 'video', targetLanguage: '../../evil' }, [cue()], DEFAULT_RULES, '../y'))
        .toEqual(['video.und.srt', 'video.und.vtt']);
      expect(() => writeProjectSubtitles(dir, { name: '../fora', targetLanguage: 'pt-BR' }, [cue()], DEFAULT_RULES, 'en'))
        .toThrow(/Caminho inválido/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
