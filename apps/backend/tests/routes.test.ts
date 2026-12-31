import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildServer, isAllowedOrigin, type AppContext } from '../src/server.js';
import { createTestApp, type TestApp } from './helpers/app.js';

const ROOT_VERSION = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as { version: string }).version;

/** Corpo multipart mínimo, montado à mão (sem dependências). */
function multipart(files: { name: string; content: string }[]) {
  const boundary = '----ssTestBoundary';
  const parts = files.map((f) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f.name}"\r\nContent-Type: application/octet-stream\r\n\r\n${f.content}\r\n`);
  return {
    payload: `${parts.join('')}--${boundary}--\r\n`,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

function addSegments(t: TestApp, projectId: string) {
  t.db.segments.replaceForProject(projectId, [
    { id: '00000000-0000-4000-8000-000000000001', idx: 0, startMs: 0, endMs: 2000, sourceText: 'Hello there.', translatedText: 'Olá.', speaker: null, confidence: 0.9, lowConfidence: false, reviewStatus: 'pending' },
    { id: '00000000-0000-4000-8000-000000000002', idx: 1, startMs: 2500, endMs: 4000, sourceText: 'Bye.', translatedText: 'Tchau.', speaker: null, confidence: 0.9, lowConfidence: false, reviewStatus: 'pending' },
  ]);
}
const SEG1 = '00000000-0000-4000-8000-000000000001';
const UNKNOWN = '99999999-9999-4999-8999-999999999999';

describe('rotas HTTP', () => {
  let t: TestApp;
  beforeEach(() => { t = createTestApp(); });
  afterEach(() => t.close());

  it('vídeos legendados: lista os em processamento e os que existem no disco, com download', async () => {
    const ready = t.createProject();
    const missing = t.createProject();
    const processing = t.createProject();
    for (const p of [ready, missing]) t.db.projects.update(p.id, { status: 'completed', outputFolder: p.id, outputVideo: 'vídeo - legendado.mp4' });
    t.db.projects.update(processing.id, { status: 'translating' });
    fs.mkdirSync(path.join(t.config.paths.output, ready.id), { recursive: true });
    fs.writeFileSync(path.join(t.config.paths.output, ready.id, 'vídeo - legendado.mp4'), 'conteudo');

    const list = (await t.call({ method: 'GET', url: '/api/videos' })).json();
    expect(list.processing.map((p: { id: string }) => p.id)).toEqual([processing.id]);
    expect(list.ready.map((r: { project: { id: string }; videoSizeBytes: number }) => [r.project.id, r.videoSizeBytes])).toEqual([[ready.id, 8]]);

    const file = await t.call({ method: 'GET', url: `/api/projects/${ready.id}/video` });
    expect(file.statusCode).toBe(200);
    expect(file.body).toBe('conteudo');
    expect(file.headers['content-disposition']).toContain(encodeURIComponent('vídeo - legendado.mp4'));
    expect((await t.call({ method: 'GET', url: `/api/projects/${missing.id}/video` })).statusCode).toBe(404);
    expect((await t.call({ method: 'GET', url: `/api/projects/${UNKNOWN}/video` })).statusCode).toBe(404);
  });

  describe('segurança da API local (SEC-002)', () => {
    it('recusa Host ausente, vazio ou fora da lista', async () => {
      // app.inject preenche um Host padrão; por isso o caso "sem Host" usa um socket real.
      await t.app.listen({ host: '127.0.0.1', port: 0 });
      const { port } = t.app.server.address() as net.AddressInfo;
      const statusLine = (raw: string) => new Promise<string>((resolve, reject) => {
        let data = '';
        const socket = net.connect(port, '127.0.0.1', () => socket.write(raw));
        socket.on('data', (chunk) => { data += chunk; });
        socket.on('close', () => resolve(data.split('\r\n')[0] ?? ''));
        socket.on('error', reject);
      });
      expect(await statusLine('GET /api/health HTTP/1.0\r\n\r\n')).toContain('403');
      expect(await statusLine('GET /api/health HTTP/1.1\r\nHost:\r\nConnection: close\r\n\r\n')).toContain('403');
      expect(await statusLine(`GET /api/health HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: close\r\n\r\n`)).toContain('200');
      expect((await t.app.inject({ method: 'GET', url: '/api/health', headers: { host: 'evil.example' } })).statusCode).toBe(403);
    });

    it('recusa Origin de outro site em ações e aceita origens locais', async () => {
      const hostile = await t.call({ method: 'POST', url: '/api/queue/pause', headers: { origin: 'https://evil.example' } });
      expect(hostile.statusCode).toBe(403);
      expect(hostile.json().error).toBe('origin_not_allowed');
      expect(t.queue.isPaused()).toBe(false);
      expect((await t.call({ method: 'POST', url: '/api/queue/pause', headers: { origin: 'null' } })).statusCode).toBe(403);
      expect((await t.call({ method: 'POST', url: '/api/queue/pause', headers: { origin: 'http://localhost:5173' } })).statusCode).toBe(200);
      expect((await t.call({ method: 'POST', url: '/api/queue/resume' })).statusCode).toBe(200); // sem Origin (curl)
    });

    it('leituras não dependem de Origin', async () => {
      expect((await t.call({ method: 'GET', url: '/api/health', headers: { origin: 'https://evil.example' } })).statusCode).toBe(200);
    });

    it('isAllowedOrigin', () => {
      const hosts = ['localhost', '127.0.0.1'];
      expect(isAllowedOrigin(undefined, hosts)).toBe(true);
      expect(isAllowedOrigin('http://127.0.0.1:3000', hosts)).toBe(true);
      expect(isAllowedOrigin('http://localhost.evil.example', hosts)).toBe(false);
      expect(isAllowedOrigin('file://', hosts)).toBe(false);
    });
  });

  describe('contrato de erros (ENG-005)', () => {
    it('health devolve a versão do package.json', async () => {
      const res = await t.call({ method: 'GET', url: '/api/health' });
      expect(res.json()).toEqual({ ok: true, version: ROOT_VERSION });
    });

    it('5xx não repassa código interno', async () => {
      const ctx = { config: t.config, db: t.db, settings: t.settings, queue: t.queue } as AppContext;
      const app = buildServer(ctx);
      app.get('/api/boom', async () => { throw Object.assign(new Error('SQLITE_ERROR: no such column'), { code: 'SQLITE_ERROR' }); });
      const res = await app.inject({ method: 'GET', url: '/api/boom', headers: { host: 'localhost' } });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: 'internal_error', message: 'Erro interno do servidor' });
      await app.close();
    });

    it('rota /api inexistente → 404 JSON', async () => {
      // O fallback SPA só existe com o frontend buildado; sem ele o Fastify responde 404.
      expect((await t.call({ method: 'GET', url: '/api/nada' })).statusCode).toBe(404);
    });
  });

  describe('projetos', () => {
    it('lista com ordenação e paginação inválidas cai nos padrões', async () => {
      t.createProject({ name: 'b' });
      t.createProject({ name: 'a' });
      const res = await t.call({ method: 'GET', url: '/api/projects?sort=zzz&limit=abc&offset=-3' });
      expect(res.statusCode).toBe(200);
      expect(res.json().total).toBe(2);
      const byName = await t.call({ method: 'GET', url: '/api/projects?sort=name&status=imported,invalido' });
      expect(byName.json().items.map((p: { name: string }) => p.name)).toEqual(['a', 'b']);
    });

    it('detalhe: id inválido 400, inexistente 404, existente 200', async () => {
      const p = t.createProject();
      expect((await t.call({ method: 'GET', url: '/api/projects/abc' })).statusCode).toBe(400);
      expect((await t.call({ method: 'GET', url: `/api/projects/${UNKNOWN}` })).statusCode).toBe(404);
      const ok = await t.call({ method: 'GET', url: `/api/projects/${p.id}` });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().project.id).toBe(p.id);
    });

    it('processar valida idiomas por lista branca (SEC-001) e responde 409 se já estiver na fila', async () => {
      const p = t.createProject();
      for (const targetLanguage of ['../../../x', 'auto', 'PT', 'pt_BR']) {
        const res = await t.call({ method: 'POST', url: `/api/projects/${p.id}/process`, payload: { targetLanguage } });
        expect(res.statusCode, targetLanguage).toBe(400);
      }
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/process`, payload: { sourceLanguage: '../x' } })).statusCode).toBe(400);
      const ok = await t.call({ method: 'POST', url: `/api/projects/${p.id}/process`, payload: { sourceLanguage: 'auto', targetLanguage: 'en' } });
      expect(ok.statusCode).toBe(200);
      const again = await t.call({ method: 'POST', url: `/api/projects/${p.id}/process`, payload: {} });
      expect(again.statusCode).toBe(409);
      expect(again.json().error).toBe('already_queued');
    });

    it('cancelar: 409 sem job ativo, 200 com job na fila', async () => {
      const p = t.createProject();
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/cancel` })).statusCode).toBe(409);
      t.queue.enqueue(p.id, {});
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/cancel` })).statusCode).toBe(200);
      expect(t.db.projects.get(p.id)?.status).toBe('cancelled');
    });

    it('salvar exige legendas e não duplica job', async () => {
      const p = t.createProject();
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/save` })).statusCode).toBe(400);
      addSegments(t, p.id);
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/save` })).statusCode).toBe(200);
      expect((await t.call({ method: 'POST', url: `/api/projects/${p.id}/save` })).statusCode).toBe(409);
    });

    it('excluir remove banco e diretório interno; lote ignora projetos ativos', async () => {
      const a = t.createProject();
      const b = t.createProject({ status: 'failed' });
      const c = t.createProject();
      t.queue.enqueue(c.id, {});
      expect((await t.call({ method: 'DELETE', url: `/api/projects/${a.id}` })).statusCode).toBe(200);
      expect(fs.existsSync(path.join(t.config.paths.projects, a.id))).toBe(false);
      const batch = await t.call({ method: 'DELETE', url: '/api/projects', payload: { ids: [b.id, c.id] } });
      expect(batch.json()).toEqual({ deleted: 1, skipped: ['video.mp4'] });
      expect((await t.call({ method: 'DELETE', url: '/api/projects', payload: {} })).statusCode).toBe(400);
    });

    it('estilo: valida e mescla', async () => {
      const p = t.createProject();
      expect((await t.call({ method: 'PUT', url: `/api/projects/${p.id}/style`, payload: { fontSize: 5 } })).statusCode).toBe(400);
      const res = await t.call({ method: 'PUT', url: `/api/projects/${p.id}/style`, payload: { bold: true } });
      expect(res.json().subtitleStyle.bold).toBe(true);
      expect(t.db.projects.get(p.id)?.unsavedChanges).toBe(true);
    });
  });

  describe('editor de legendas', () => {
    it('PATCH de segmento: 404 inexistente, 400 tempo invertido, 200 e SRT regravado', async () => {
      const p = t.createProject({ detectedLanguage: 'en' });
      addSegments(t, p.id);
      expect((await t.call({ method: 'PATCH', url: `/api/segments/${UNKNOWN}`, payload: { sourceText: 'x' } })).statusCode).toBe(404);
      const inverted = await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { endMs: 0 } });
      expect(inverted.statusCode).toBe(400);
      expect(inverted.json().error).toBe('invalid_timing');
      const ok = await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { translatedText: 'Oi!' } });
      expect(ok.statusCode).toBe(200);
      const dir = path.join(t.config.paths.projects, p.id);
      expect(fs.readFileSync(path.join(dir, 'video.pt-BR.srt'), 'utf8')).toContain('Oi!');
      expect(fs.existsSync(path.join(dir, 'video.en.srt'))).toBe(true);
    });

    it('PATCH de tempo não cria sobreposição nova (ENG-010)', async () => {
      const p = t.createProject();
      addSegments(t, p.id); // SEG1 0–2000, SEG2 2500–4000
      const SEG2 = '00000000-0000-4000-8000-000000000002';
      const invade = await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { endMs: 3000 } });
      expect(invade.statusCode).toBe(400);
      expect(invade.json().error).toBe('timing_overlap');
      expect(t.db.segments.get(SEG1)?.endMs).toBe(2000);
      // Encostar no vizinho é permitido.
      expect((await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { endMs: 2500 } })).statusCode).toBe(200);
      // Sobreposição que já existia (ex.: Duplicar) pode ser ajustada até sumir.
      const dup = await t.call({ method: 'POST', url: `/api/projects/${p.id}/segments/batch`, payload: { action: 'duplicate', segmentId: SEG2 } });
      const copy = (dup.json().segments as { id: string; idx: number }[]).find((s) => s.idx === 2)!;
      expect((await t.call({ method: 'PATCH', url: `/api/segments/${SEG2}`, payload: { endMs: 3200 } })).statusCode).toBe(200);
      expect((await t.call({ method: 'PATCH', url: `/api/segments/${copy.id}`, payload: { startMs: 3200 } })).statusCode).toBe(200);
    });

    it('PATCH que pula o vizinho reordena as legendas por tempo (ENG-010)', async () => {
      const p = t.createProject();
      addSegments(t, p.id);
      const res = await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { startMs: 5000, endMs: 6000 } });
      expect(res.statusCode).toBe(200);
      const list = t.db.segments.listByProject(p.id);
      expect(list.map((s) => [s.idx, s.startMs])).toEqual([[0, 2500], [1, 5000]]);
      expect(res.json().segment.idx).toBe(1);
    });

    it('idioma inválido persistido vira "und" no nome do arquivo (SEC-001)', async () => {
      const p = t.createProject({ targetLanguage: '../../evil', detectedLanguage: '../x' });
      addSegments(t, p.id);
      await t.call({ method: 'PATCH', url: `/api/segments/${SEG1}`, payload: { translatedText: 'Oi' } });
      const dir = path.join(t.config.paths.projects, p.id);
      expect(fs.readdirSync(dir).sort()).toEqual(['video.und.srt', 'video.und.vtt']);
      expect(fs.existsSync(path.join(t.tmp, 'evil.srt'))).toBe(false);
    });

    it('lote: dividir e segmento inexistente', async () => {
      const p = t.createProject();
      addSegments(t, p.id);
      const split = await t.call({ method: 'POST', url: `/api/projects/${p.id}/segments/batch`, payload: { action: 'split', segmentId: SEG1, atMs: 1000 } });
      expect(split.statusCode).toBe(200);
      expect(split.json().segments).toHaveLength(3);
      const missing = await t.call({ method: 'POST', url: `/api/projects/${p.id}/segments/batch`, payload: { action: 'delete', segmentId: UNKNOWN } });
      expect(missing.statusCode).toBe(404);
      const noParam = await t.call({ method: 'POST', url: `/api/projects/${p.id}/segments/batch`, payload: { action: 'merge' } });
      expect(noParam.statusCode).toBe(400);
    });

    it('download de legenda renderizada do banco', async () => {
      const p = t.createProject();
      addSegments(t, p.id);
      const srt = await t.call({ method: 'GET', url: `/api/projects/${p.id}/subtitles/video.pt-BR.srt` });
      expect(srt.statusCode).toBe(200);
      expect(srt.body).toContain('Olá.');
      expect((await t.call({ method: 'GET', url: `/api/projects/${p.id}/subtitles/..%2F..%2Fx` })).statusCode).toBe(400);
    });
  });

  describe('mídia', () => {
    it('404 sem arquivo; 206 com Range', async () => {
      const p = t.createProject();
      expect((await t.call({ method: 'GET', url: `/api/projects/${p.id}/media` })).statusCode).toBe(404);
      fs.writeFileSync(path.join(t.config.paths.projects, p.id, 'source.mp4'), '0123456789');
      const part = await t.call({ method: 'GET', url: `/api/projects/${p.id}/media`, headers: { range: 'bytes=2-5' } });
      expect(part.statusCode).toBe(206);
      expect(part.body).toBe('2345');
    });
  });

  describe('configurações e modelos', () => {
    it('settings: leitura, atualização parcial e validação de idioma', async () => {
      const get = await t.call({ method: 'GET', url: '/api/settings' });
      expect(get.json().settings.translation.targetLanguage).toBe('pt-BR');
      const bad = await t.call({ method: 'PATCH', url: '/api/settings', payload: { translation: { targetLanguage: '../x' } } });
      expect(bad.statusCode).toBe(400);
      const ok = await t.call({ method: 'PATCH', url: '/api/settings', payload: { performance: { pauseOnLowMemoryMb: 2048 } } });
      expect(ok.json().settings.performance).toEqual({ concurrency: 1, pauseOnLowMemoryMb: 2048 });
    });

    it('download de modelo valida o corpo com 400', async () => {
      expect((await t.call({ method: 'POST', url: '/api/models/download' })).statusCode).toBe(400);
      expect((await t.call({ method: 'POST', url: '/api/models/download', payload: { kind: 'x', id: 'small' } })).statusCode).toBe(400);
      expect((await t.call({ method: 'POST', url: '/api/models/download', payload: { kind: 'whisper', id: '../x' } })).statusCode).toBe(400);
    });
  });

  describe('uploads', () => {
    it('sem arquivos → 400', async () => {
      const res = await t.call({ method: 'POST', url: '/api/uploads', ...multipart([]) });
      expect(res.statusCode).toBe(400);
    });
  });
});

describe('upload usa os idiomas padrão das Configurações (ENG-004)', () => {
  let t: TestApp;
  beforeEach(() => {
    // ffprobe simulado: script que imprime metadados de um MP4 com áudio, sem precisar do FFmpeg.
    const fake = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ss-ffprobe-')), 'ffprobe');
    fs.writeFileSync(fake, `#!/bin/sh\necho '{"format":{"duration":"3.5","format_name":"mov,mp4,m4a"},"streams":[{"codec_type":"audio"}]}'\n`, { mode: 0o755 });
    t = createTestApp({ FFPROBE_BIN: fake });
  });
  afterEach(() => t.close());

  it('grava sourceLanguage/targetLanguage do settings no projeto', async () => {
    t.settings.update({ transcription: { language: 'en' }, translation: { targetLanguage: 'es' } });
    const res = await t.call({ method: 'POST', url: '/api/uploads', ...multipart([{ name: 'clip.mp4', content: 'fake-media' }]) });
    expect(res.statusCode).toBe(200);
    const [item] = res.json().results;
    expect(item.error ?? null).toBeNull();
    expect(item.ok).toBe(true);
    const project = t.db.projects.get(item.projectId)!;
    expect(project.sourceLanguage).toBe('en');
    expect(project.targetLanguage).toBe('es');
    expect(project.name).toBe('clip');
  });
});

describe('diagnóstico com cache (PERF-001)', () => {
  let t: TestApp;
  beforeEach(() => { t = createTestApp({ FFMPEG_BIN: '/nonexistent/ffmpeg' }); });
  afterEach(() => t.close());

  it('executa o worker uma vez dentro do TTL e de novo com refresh=1', async () => {
    let calls = 0;
    t.queue.getWorker().systemInfo = (async () => { calls++; return { ok: true }; }) as never;
    const [a, b] = await Promise.all([
      t.call({ method: 'GET', url: '/api/system/info' }),
      t.call({ method: 'GET', url: '/api/system/info' }),
    ]);
    await t.call({ method: 'GET', url: '/api/system/info' });
    expect(a.statusCode).toBe(200);
    expect(b.json().worker).toEqual({ ok: true });
    expect(b.json().paths).toEqual({ storage: t.config.paths.storage, output: t.config.paths.output });
    expect(calls).toBe(1);
    await t.call({ method: 'GET', url: '/api/system/info?refresh=1' });
    expect(calls).toBe(2);
  });
});

describe('frontend estático e fallback SPA (@fastify/static 11)', () => {
  let t: TestApp;
  let dist: string;
  beforeEach(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-dist-'));
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Subtitle Studio</title>');
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dist, '.env'), 'SEGREDO=nao-servir');
    t = createTestApp({}, { frontendDist: dist });
  });
  afterEach(async () => {
    await t.close();
    fs.rmSync(dist, { recursive: true, force: true });
  });

  it('serve index, assets e rotas do React; /api inexistente segue 404 JSON', async () => {
    expect((await t.call({ method: 'GET', url: '/' })).body).toContain('Subtitle Studio');
    expect((await t.call({ method: 'GET', url: '/assets/app.js' })).body).toBe('console.log(1)');
    const spa = await t.call({ method: 'GET', url: '/projetos/123' });
    expect(spa.statusCode).toBe(200);
    expect(spa.body).toContain('Subtitle Studio');
    const api = await t.call({ method: 'GET', url: '/api/nada' });
    expect(api.statusCode).toBe(404);
    expect(api.json().error).toBe('not_found');
  });

  it('nunca entrega arquivos que começam com ponto', async () => {
    const res = await t.call({ method: 'GET', url: '/.env' });
    expect(res.body).not.toContain('SEGREDO');
  });
});
