import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';
import { AppError, badRequest, conflict, notFound } from '../../utils/errors.js';
import { assertValidId, safeJoin } from '../../utils/paths.js';
import { launchDetached } from '../../services/process.js';
import { PROJECT_STATUSES } from '../../database/types.js';
import { fixTiming } from '../subtitles/layout.js';
import { assertProviderAllowed } from '../translation/policy.js';
import { toSrt } from '../subtitles/srt.js';
import { toVtt } from '../subtitles/vtt.js';
import { writeProjectSubtitles } from '../export/subtitle-files.js';
import { languageCodeSchema, sourceLanguageSchema } from '../../utils/languages.js';
import { subtitleRules } from '../settings/schema.js';
import {
  opDelete, opDuplicate, opInsert, opMerge, opReplaceAll, opShift, opSplit, type EditableCue,
} from '../subtitles/ops.js';
import { DEFAULT_SUBTITLE_STYLE, type Segment, type SubtitleStyle } from '../../database/types.js';

const processSchema = z.object({
  sourceLanguage: sourceLanguageSchema.optional(),
  model: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3']).optional(),
  provider: z.enum(['nllb', 'ollama']).optional(),
  targetLanguage: languageCodeSchema.optional(),
});

const listQuerySchema = z.object({
  search: z.string().max(200).optional(),
  status: z.string().max(300).optional(),
  language: z.string().max(10).optional(),
  limit: z.coerce.number().int().min(1).max(200).catch(50),
  offset: z.coerce.number().int().min(0).catch(0),
  // Valor desconhecido cai na ordenação padrão em vez de gerar SQL inválido (ENG-005).
  sort: z.enum(['created_desc', 'created_asc', 'name', 'duration']).catch('created_desc'),
});

const segmentPatchSchema = z.object({
  startMs: z.number().int().min(0).optional(),
  endMs: z.number().int().min(0).optional(),
  sourceText: z.string().max(2000).optional(),
  translatedText: z.string().max(2000).optional(),
  reviewStatus: z.enum(['pending', 'reviewed']).optional(),
});

export function registerProjectRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config, settings } = ctx;
  const queue = () => ctx.queue;

  app.get('/api/projects', async (req) => {
    const q = listQuerySchema.parse(req.query ?? {});
    const statuses = q.status ? q.status.split(',').filter((st) => (PROJECT_STATUSES as readonly string[]).includes(st)) : undefined;
    return db.projects.list({
      search: q.search || undefined,
      status: statuses as never,
      language: q.language || undefined,
      limit: q.limit,
      offset: q.offset,
      sort: q.sort,
    });
  });

  app.get('/api/projects/:id', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const segments = db.segments.listByProject(id);
    const dir = safeJoin(config.paths.projects, id);
    const files = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((f) => /\.(srt|vtt)$/i.test(f))
      : [];
    const job = db.jobs.activeForProject(id);
    const outputPath = project.outputFolder ? safeJoin(config.paths.output, project.outputFolder) : null;
    const savedVideoExists = !!(outputPath && project.outputVideo && fs.existsSync(path.join(outputPath, project.outputVideo)));
    return { project, segments, subtitleFiles: files, activeJob: job, outputPath, outputRoot: config.paths.output, savedVideoExists };
  });

  // Exclusão em lote: { ids: [...] } ou { status: 'failed' } para limpar por filtro.
  // Projetos em processamento são ignorados por segurança.
  const deleteSchema = z.object({
    ids: z.array(z.string().uuid()).max(200).optional(),
    status: z.array(z.enum(PROJECT_STATUSES)).max(12).optional(),
  }).refine((b) => (b.ids?.length ?? 0) > 0 || (b.status?.length ?? 0) > 0, { message: 'Informe ids ou status' });

  app.delete('/api/projects', async (req) => {
    const body = deleteSchema.parse(req.body ?? {});
    let targets: string[];
    if (body.ids?.length) {
      targets = body.ids;
    } else {
      targets = db.projects.list({ status: body.status, limit: 500 }).items.map((p) => p.id);
    }
    let deleted = 0;
    const skipped: string[] = [];
    for (const id of targets) {
      const p = db.projects.get(id);
      if (!p) continue;
      if (db.jobs.activeForProject(id)) {
        skipped.push(p.originalFilename);
        continue;
      }
      db.projects.delete(id);
      await fsp.rm(safeJoin(config.paths.projects, id), { recursive: true, force: true });
      deleted++;
    }
    return { deleted, skipped };
  });

  app.delete('/api/projects/:id', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    queue().cancelProject(id);
    db.projects.delete(id);
    await fsp.rm(safeJoin(config.paths.projects, id), { recursive: true, force: true });
    return { ok: true };
  });

  app.post('/api/projects/:id/process', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const body = processSchema.parse(req.body ?? {});
    assertProviderAllowed(body.provider, config.allowNonCommercialModels);
    const job = queue().enqueue(id, body);
    if (!job) throw conflict('Este projeto já está na fila ou em processamento', 'already_queued');
    return { job };
  });

  app.post('/api/projects/:id/cancel', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    if (!queue().cancelProject(id)) throw conflict('Nenhum processamento ativo para este projeto', 'not_running');
    return { ok: true };
  });

  app.patch('/api/segments/:id', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const patch = segmentPatchSchema.parse(req.body ?? {});
    const current = db.segments.get(id);
    if (!current) throw notFound('Segmento');
    const startMs = patch.startMs ?? current.startMs;
    const endMs = patch.endMs ?? current.endMs;
    if (endMs <= startMs) throw badRequest('O fim da legenda deve ser depois do início', 'invalid_timing');
    // ENG-010: a exportação (fixTiming) corta sobreposições em silêncio; por isso a edição não pode
    // criar uma sobreposição nova. As que já existem (ex.: após "Duplicar") podem ser ajustadas.
    const timingChanged = startMs !== current.startMs || endMs !== current.endMs;
    if (timingChanged) {
      const overlaps = (s: { startMs: number; endMs: number }, a: number, b: number) => s.startMs < b && a < s.endMs;
      const clash = db.segments.listByProject(current.projectId)
        .find((s) => s.id !== id && overlaps(s, startMs, endMs) && !overlaps(s, current.startMs, current.endMs));
      if (clash) {
        throw badRequest(`Esse tempo sobrepõe a legenda nº ${clash.idx + 1}. Ajuste a vizinha antes.`, 'timing_overlap');
      }
    }
    let seg = db.segments.update(id, patch);
    if (timingChanged) seg = reorderByTime(db, seg.projectId, id) ?? seg;
    db.projects.update(seg.projectId, { unsavedChanges: true });
    regenerateSubtitleFiles(db, config, settings, seg.projectId);
    return { segment: seg };
  });

  // Download SEMPRE renderizado a partir dos segmentos atuais (edições refletidas).
  app.get('/api/projects/:id/subtitles/:file', async (req, reply) => {
    const { id, file } = req.params as { id: string; file: string };
    assertValidId(id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const m = /^(.+)\.([a-zA-Z-]+)\.(srt|vtt)$/i.exec(file);
    if (!m) throw badRequest('Arquivo inválido');
    const kind = m[2]!.toLowerCase() === project.targetLanguage.toLowerCase() ? 'translated' : 'original';
    const format = m[3]!.toLowerCase();
    const cues = projectCues(db, id);
    if (!cues.length) throw notFound('Legenda');
    const rules = subtitleRules(settings.get());
    const mediaMs = project.durationSec ? Math.round(project.durationSec * 1000) : null;
    const timed = fixTiming(cues, rules, mediaMs);
    const body = format === 'srt' ? toSrt(timed, rules, kind) : toVtt(timed, rules, kind);
    return reply
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file)}`)
      .type('text/plain; charset=utf-8')
      .send(body);
  });

  // --- Editor de legendas ---

  const batchSchema = z.object({
    action: z.enum(['split', 'merge', 'delete', 'duplicate', 'insert', 'shift', 'replace']),
    segmentId: z.string().optional(),
    atMs: z.number().int().optional(),
    afterIdx: z.number().int().optional(),
    offsetMs: z.number().int().optional(),
    fromSegment: z.boolean().optional(),
    find: z.string().max(500).optional(),
    replace: z.string().max(2000).optional(),
    field: z.enum(['sourceText', 'translatedText']).optional(),
    caseSensitive: z.boolean().optional(),
    wholeWord: z.boolean().optional(),
  });

  app.post('/api/projects/:id/segments/batch', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const body = batchSchema.parse(req.body ?? {});
    let cues = projectCues(db, id);
    let changed = cues.length;
    try {
    switch (body.action) {
      case 'split':
        cues = opSplit(cues, need(body.segmentId, 'segmentId'), body.atMs);
        break;
      case 'merge':
        cues = opMerge(cues, need(body.segmentId, 'segmentId'));
        break;
      case 'delete':
        cues = opDelete(cues, need(body.segmentId, 'segmentId'));
        break;
      case 'duplicate':
        cues = opDuplicate(cues, need(body.segmentId, 'segmentId'));
        break;
      case 'insert':
        cues = opInsert(cues, body.afterIdx ?? -1, body.atMs ?? 0);
        break;
      case 'shift':
        cues = opShift(cues, body.segmentId ?? null, body.offsetMs ?? 0, !!body.fromSegment);
        break;
      case 'replace': {
        const r = opReplaceAll(cues, {
          find: need(body.find, 'find'), replace: body.replace ?? '',
          field: body.field ?? 'translatedText',
          caseSensitive: body.caseSensitive, wholeWord: body.wholeWord,
        });
        cues = r.cues;
        changed = r.changed;
        break;
      }
    }
    } catch (err) {
      if (err instanceof Error && err.message.includes('não encontrado')) throw notFound('Segmento');
      throw badRequest(err instanceof Error ? err.message : String(err));
    }
    persistCues(db, id, cues);
    if (changed > 0) db.projects.update(id, { unsavedChanges: true });
    regenerateSubtitleFiles(db, config, settings, id);
    return { changed, segments: db.segments.listByProject(id) };
  });

  const styleSchema = z.object({
    fontFamily: z.string().max(100),
    fontSize: z.number().min(10).max(200),
    color: z.string().max(20),
    bold: z.boolean(),
    outline: z.boolean(),
    outlineColor: z.string().max(20),
    shadow: z.boolean(),
    background: z.boolean(),
    bgOpacity: z.number().min(0).max(1),
    position: z.enum(['bottom', 'top', 'center']),
  }).partial();

  app.put('/api/projects/:id/style', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const patch = styleSchema.parse(req.body ?? {});
    const style: SubtitleStyle = { ...DEFAULT_SUBTITLE_STYLE, ...project.subtitleStyle, ...patch };
    const updated = db.projects.update(id, { subtitleStyle: style, unsavedChanges: true });
    return { subtitleStyle: updated.subtitleStyle };
  });

  // Salva (ou re-salva, sobrescrevendo) o vídeo legendado em "Meus Projetos".
  app.post('/api/projects/:id/save', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    if (!db.segments.listByProject(id).length) throw badRequest('Processe o vídeo antes de salvar', 'no_segments');
    const job = queue().enqueueExport(id);
    if (!job) throw conflict('Este projeto já está em processamento ou sendo salvo', 'already_queued');
    return { job };
  });

  // Abre a pasta do projeto no gerenciador de arquivos do sistema (servidor é local).
  app.post('/api/projects/:id/open-folder', async (req) => {
    const id = assertValidId((req.params as { id: string }).id);
    const project = db.projects.get(id);
    if (!project) throw notFound('Projeto');
    const dir = project.outputFolder ? safeJoin(config.paths.output, project.outputFolder) : config.paths.output;
    fs.mkdirSync(dir, { recursive: true });
    if (!(await launchDetached('xdg-open', [dir]))) {
      throw new AppError(501, 'open_folder_unavailable', `Abra manualmente: ${dir}`);
    }
    return { ok: true, path: dir };
  });
}

function need<T>(v: T | undefined, name: string): T {
  if (v === undefined || v === null || v === '') throw badRequest(`Parâmetro ausente: ${name}`);
  return v;
}

function projectCues(db: AppContext['db'], projectId: string): EditableCue[] {
  return db.segments.listByProject(projectId).map((s) => ({ ...s }));
}

function persistCues(db: AppContext['db'], projectId: string, cues: EditableCue[]) {
  db.segments.replaceForProject(projectId, cues.map((c) => ({
    id: c.id, idx: c.idx, startMs: c.startMs, endMs: c.endMs, sourceText: c.sourceText,
    translatedText: c.translatedText, speaker: c.speaker, confidence: c.confidence,
    lowConfidence: c.lowConfidence, reviewStatus: c.reviewStatus,
  })));
}

/** Se um tempo editado tirou a lista de ordem, renumera os segmentos por tempo e devolve o editado. */
function reorderByTime(db: AppContext['db'], projectId: string, segmentId: string) {
  const cues = projectCues(db, projectId);
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.idx - b.idx);
  if (sorted.every((c, i) => c.id === cues[i]!.id)) return null;
  sorted.forEach((c, i) => { c.idx = i; });
  persistCues(db, projectId, sorted);
  return db.segments.get(segmentId);
}

/** Regrava SRT/VTT no diretório do projeto após edições. */
function regenerateSubtitleFiles(db: AppContext['db'], config: AppContext['config'], settings: AppContext['settings'], projectId: string) {
  const project = db.projects.get(projectId);
  if (!project) return;
  const segments = db.segments.listByProject(projectId);
  if (!segments.length) return;
  const rules = subtitleRules(settings.get());
  const cues = segments.map((s: Segment) => ({
    startMs: s.startMs, endMs: s.endMs, sourceText: s.sourceText,
    translatedText: s.translatedText, confidence: s.confidence, lowConfidence: s.lowConfidence, speaker: s.speaker,
  }));
  const timed = fixTiming(cues, rules, project.durationSec ? Math.round(project.durationSec * 1000) : null);
  const dir = safeJoin(config.paths.projects, projectId);
  writeProjectSubtitles(dir, project, timed, rules, project.detectedLanguage ?? project.sourceLanguage);
}
