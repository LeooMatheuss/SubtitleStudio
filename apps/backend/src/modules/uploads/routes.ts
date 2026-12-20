import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { AppError, badRequest, errorMessage } from '../../utils/errors.js';
import { DEFAULT_SUBTITLE_STYLE } from '../../database/types.js';
import { newId, safeExtension, safeJoin, sanitizeDisplayName, stripExtension } from '../../utils/paths.js';
import { probeFile, validateImport } from '../media/ffprobe.js';

export interface UploadItemResult {
  filename: string;
  ok: boolean;
  projectId?: string;
  error?: string;
  duplicateOf?: string | null;
}

export function registerUploadRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post('/api/uploads', async (req) => {
    const results: UploadItemResult[] = [];
    let count = 0;
    for await (const part of req.parts()) {
      if (part.type !== 'file') continue;
      count++;
      if (count > ctx.config.maxBatchFiles) {
        part.file.resume();
        results.push({ filename: part.filename, ok: false, error: `Limite de ${ctx.config.maxBatchFiles} arquivos por lote` });
        continue;
      }
      results.push(await handleFile(part.filename ?? 'arquivo', part.file, ctx));
    }
    if (!results.length) throw badRequest('Nenhum arquivo enviado');
    return { results };
  });
}

async function handleFile(
  rawName: string,
  stream: Readable,
  ctx: AppContext,
): Promise<UploadItemResult> {
  const display = sanitizeDisplayName(rawName);
  const ext = safeExtension(rawName);
  const tmpPath = safeJoin(ctx.config.paths.temporary, `upload-${newId()}${ext}`);
  const hash = crypto.createHash('sha256');
  let size = 0;
  try {
    stream.on('data', (chunk: Buffer) => {
      hash.update(chunk);
      size += chunk.length;
    });
    await pipeline(stream, fs.createWriteStream(tmpPath));
    if ((stream as Readable & { truncated?: boolean }).truncated) {
      throw new AppError(400, 'upload_too_large', 'Arquivo acima do limite de tamanho configurado');
    }
    const fileHash = hash.digest('hex');

    const probe = await probeFile(ctx.config.ffprobeBin, tmpPath, ctx.log);
    validateImport(ext, probe);

    const duplicate = ctx.db.projects.findByHash(fileHash);
    const id = newId();
    const projectDir = safeJoin(ctx.config.paths.projects, id);
    await fsp.mkdir(projectDir, { recursive: true });
    const stored = `source${ext}`;
    await fsp.rename(tmpPath, safeJoin(projectDir, stored));

    // Idiomas padrão vêm das Configurações (ENG-004); o processamento pode sobrescrevê-los.
    const prefs = ctx.settings.get();
    const project = ctx.db.projects.create({
      id,
      name: stripExtension(display),
      originalFilename: display,
      storedFilename: stored,
      fileHash,
      duplicateOf: duplicate?.id ?? null,
      sizeBytes: size,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      hasVideo: probe.hasVideo,
      hasAudio: probe.hasAudio,
      container: probe.container,
      sourceLanguage: prefs.transcription.language,
      detectedLanguage: null,
      languageProbability: null,
      targetLanguage: prefs.translation.targetLanguage,
      transcriptionModel: null,
      translationProvider: null,
      status: 'imported',
      stageMessage: 'Aguardando início do processamento',
      progress: 0,
      error: null,
      subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE },
      processingStartedAt: null,
      processingFinishedAt: null,
    });
    return { filename: display, ok: true, projectId: project.id, duplicateOf: project.duplicateOf };
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    const message = err instanceof AppError ? err.message : `Erro ao importar: ${errorMessage(err)}`;
    ctx.log.warn({ err, file: display }, 'falha na importação');
    return { filename: display, ok: false, error: message };
  }
}
