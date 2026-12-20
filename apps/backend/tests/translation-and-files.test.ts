import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { OllamaTranslationProvider } from '../src/modules/translation/ollama.js';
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
