/**
 * Teste de integração REAL: sobe o servidor, importa um vídeo com fala em inglês,
 * executa o pipeline completo (ffmpeg + faster-whisper + NLLB) e valida o SRT.
 * Requer: ffmpeg, venv do worker e modelos baixados (small + nllb).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';
import { createDatabase } from '../../src/database/index.js';
import { SettingsService } from '../../src/modules/settings/service.js';
import { QueueRunner } from '../../src/modules/queue/runner.js';
import { buildServer, type AppContext } from '../../src/server.js';
import type { FastifyInstance } from 'fastify';

const FIXTURE = path.resolve(__dirname, '../../../../tests/fixtures/jfk.mp4');
const HAS_FIXTURE = fs.existsSync(FIXTURE);

// Com REQUIRE_E2E=1 a ausência da fixture é falha, não "skipped" (TEST-001).
if (!HAS_FIXTURE && process.env.REQUIRE_E2E === '1') {
  throw new Error(`Fixture ausente: ${FIXTURE}. Veja "Teste de integração" no README para obtê-la.`);
}

describe.skipIf(!HAS_FIXTURE)('pipeline E2E', () => {
  let server: FastifyInstance;
  let runner: QueueRunner;
  let baseUrl: string;
  let storage: string;
  let db: ReturnType<typeof createDatabase> | undefined;

  beforeAll(async () => {
    storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-it-'));
    process.env.STORAGE_DIR = storage;
    // Saída isolada: o teste nunca escreve em "Meus Projetos/" do repositório (DEVOPS-002).
    process.env.OUTPUT_DIR = path.join(storage, 'out');
    process.env.MODELS_DIR = path.resolve(__dirname, '../../../../storage/models');
    process.env.HOST = '127.0.0.1';
    const config = loadConfig();
    for (const d of [config.paths.projects, config.paths.temporary, config.paths.models]) {
      fs.mkdirSync(d, { recursive: true });
    }
    db = createDatabase(path.join(storage, 'test.db'));
    const settings = new SettingsService(db.settings);
    // NLLB explícito: o padrão agora é o Ollama (licença comercial), que o E2E não exige instalado.
    settings.update({ transcription: { model: 'small' }, translation: { provider: 'nllb' }, general: { autoCleanupAudio: false } });
    const ctx = { config, db, settings } as AppContext;
    server = buildServer(ctx);
    ctx.log = server.log;
    runner = new QueueRunner(config, db, settings, server.log);
    ctx.queue = runner;
    runner.start();
    await server.listen({ host: '127.0.0.1', port: 0 });
    const addr = server.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }, 30000);

  afterAll(async () => {
    runner?.stop();
    await server?.close();
    db?.close();
    if (storage) fs.rmSync(storage, { recursive: true, force: true });
  });

  it('executa o fluxo completo: upload → transcrição → tradução → SRT PT-BR', async () => {
    // Upload
    const form = new FormData();
    form.append('files', new Blob([fs.readFileSync(FIXTURE)]), 'jfk.mp4');
    const up = await fetch(`${baseUrl}/api/uploads`, { method: 'POST', body: form });
    expect(up.status).toBe(200);
    const { results } = await up.json() as { results: { ok: boolean; projectId: string }[] };
    expect(results[0]!.ok).toBe(true);
    const projectId = results[0]!.projectId;

    // Inicia processamento
    const proc = await fetch(`${baseUrl}/api/projects/${projectId}/process`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    expect(proc.status).toBe(200);

    // Aguarda conclusão (até 5 min — CPU)
    type ProjectView = { status: string; error?: string; detectedLanguage?: string } | null;
    let project: ProjectView = null;
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline) {
      const res = await fetch(`${baseUrl}/api/projects/${projectId}`);
      const data = await res.json() as { project: ProjectView };
      project = data.project;
      if (project && ['awaiting_review', 'completed', 'failed', 'cancelled'].includes(project.status)) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    // 'awaiting_review' ocorre antes do salvamento automático do vídeo terminar;
    // 'completed' quando o vídeo legendado já está na pasta de saída.
    expect(['awaiting_review', 'completed'], project?.error ?? '').toContain(project?.status);
    expect(project?.detectedLanguage).toBe('en');

    // Segmentos persistidos
    const detail = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json() as {
      segments: { id: string; sourceText: string; translatedText: string; startMs: number; endMs: number }[];
      subtitleFiles: string[];
    };
    expect(detail.segments.length).toBeGreaterThan(0);
    const joined = detail.segments.map((s) => s.sourceText.toLowerCase()).join(' ');
    expect(joined).toContain('americans');
    const translated = detail.segments.map((s) => s.translatedText).join(' ').toLowerCase();
    expect(translated.length).toBeGreaterThan(0);
    expect(translated).not.toBe(joined);

    // SRT baixável e com timestamps válidos
    const srtFile = detail.subtitleFiles.find((f) => f.endsWith('.pt-BR.srt'));
    expect(srtFile).toBeTruthy();
    const dl = await fetch(`${baseUrl}/api/projects/${projectId}/subtitles/${encodeURIComponent(srtFile!)}`);
    expect(dl.status).toBe(200);
    const srt = await dl.text();
    expect(srt).toMatch(/\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}/);
    // Sem sobreposição temporal
    const stamps = [...srt.matchAll(/(\d{2}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2}):(\d{2}):(\d{2}),(\d{3})/g)]
      .map((m) => [m.slice(1, 5), m.slice(5, 9)].map((g) => (+g[0]! * 3600 + +g[1]! * 60 + +g[2]!) * 1000 + +g[3]!));
    for (let i = 1; i < stamps.length; i++) {
      expect(stamps[i]![0]).toBeGreaterThanOrEqual(stamps[i - 1]![1]!);
    }

    // Streaming de mídia com Range (seek do player)
    const full = await fetch(`${baseUrl}/api/projects/${projectId}/media`);
    expect(full.status).toBe(200);
    const total = Number(full.headers.get('content-length'));
    expect(total).toBeGreaterThan(0);
    const partial = await fetch(`${baseUrl}/api/projects/${projectId}/media`, {
      headers: { Range: 'bytes=100-199' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toMatch(/^bytes 100-\d+\/\d+$/);
    const chunk = Buffer.from(await partial.arrayBuffer());
    expect(chunk.length).toBeGreaterThan(0);

    // Edição via batch: dividir, unir e substituir refletem no SRT dinâmico
    const before = detail.segments.length;
    const batch = await fetch(`${baseUrl}/api/projects/${projectId}/segments/batch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'split', segmentId: detail.segments[0]!.id ?? undefined }),
    });
    expect(batch.status).toBe(200);
    const afterSplit = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json() as typeof detail;
    expect(afterSplit.segments.length).toBe(before + 1);

    const merge = await fetch(`${baseUrl}/api/projects/${projectId}/segments/batch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'merge', segmentId: afterSplit.segments[0]!.id ?? undefined }),
    });
    expect(merge.status).toBe(200);

    // Edição de tradução aparece no SRT baixado em seguida (render dinâmico)
    const segId = afterSplit.segments[0]!.id;
    if (segId) {
      await fetch(`${baseUrl}/api/segments/${segId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translatedText: 'Texto editado para teste', reviewStatus: 'reviewed' }),
      });
      const dl2 = await fetch(`${baseUrl}/api/projects/${projectId}/subtitles/${encodeURIComponent(srtFile!)}`);
      expect(await dl2.text()).toContain('Texto editado para teste');
    }

    // Estilo da legenda persiste por projeto
    const styleRes = await fetch(`${baseUrl}/api/projects/${projectId}/style`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ color: '#facc15', position: 'top' }),
    });
    const styleBody = await styleRes.json() as { subtitleStyle: { color: string; position: string } };
    expect(styleBody.subtitleStyle.color).toBe('#facc15');
    expect(styleBody.subtitleStyle.position).toBe('top');

    // Salvamento do vídeo legendado na pasta de saída (e sobrescrita)
    const waitDone = async () => {
      const saveDeadline = Date.now() + 120_000;
      for (;;) {
        const p = await (await fetch(`${baseUrl}/api/projects/${projectId}`)).json() as {
          project: { status: string; outputFolder?: string | null; outputVideo?: string | null };
          outputPath: string | null;
        };
        if (['completed', 'awaiting_review'].includes(p.project.status) && p.project.outputFolder) return p;
        if (!['queued', 'exporting', 'completed'].includes(p.project.status)) throw new Error(`status inesperado: ${p.project.status}`);
        if (Date.now() > saveDeadline) throw new Error('timeout aguardando salvamento');
        await new Promise((r) => setTimeout(r, 1000));
      }
    };
    await fetch(`${baseUrl}/api/projects/${projectId}/save`, { method: 'POST' });
    const saved = await waitDone();
    expect(saved.project.outputFolder).toBeTruthy();
    const outDir = saved.outputPath!;
    const videoName = saved.project.outputVideo!;
    const videoPath = path.join(outDir, videoName);
    expect(fs.existsSync(videoPath)).toBe(true);
    expect(fs.statSync(videoPath).size).toBeGreaterThan(0);
    expect(videoName).toContain('legendado');
    // Legendas também são gravadas na mesma pasta
    expect(fs.readdirSync(outDir).some((f) => f.endsWith('.pt-BR.srt'))).toBe(true);
    // Segundo salvamento sobrescreve sem duplicar arquivos
    const mtime1 = fs.statSync(videoPath).mtimeMs;
    await new Promise((r) => setTimeout(r, 50));
    await fetch(`${baseUrl}/api/projects/${projectId}/save`, { method: 'POST' });
    await waitDone();
    const filesNow = fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4'));
    expect(filesNow).toEqual([videoName]);
    expect(fs.statSync(videoPath).mtimeMs).toBeGreaterThan(mtime1);
    expect(fs.existsSync(path.join(outDir, `.${videoName}.tmp.mp4`))).toBe(false);
  }, 320_000);

  it('rejeita host externo (DNS rebinding)', async () => {
    // fetch não permite forjar o header Host; usa http.request direto.
    const { request } = await import('node:http');
    const url = new URL(`${baseUrl}/api/health`);
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: url.hostname, port: url.port, path: url.pathname, headers: { Host: 'evil.example.com' } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', reject);
      req.end();
    });
    expect(status).toBe(403);
  });

  it('rejeita arquivo inválido', async () => {
    const form = new FormData();
    form.append('files', new Blob([Buffer.from('isso não é um vídeo')]), 'falso.mp4');
    const res = await fetch(`${baseUrl}/api/uploads`, { method: 'POST', body: form });
    const { results } = await res.json() as { results: { ok: boolean; error?: string }[] };
    expect(results[0]!.ok).toBe(false);
    expect(results[0]!.error).toBeTruthy();
  });
});
