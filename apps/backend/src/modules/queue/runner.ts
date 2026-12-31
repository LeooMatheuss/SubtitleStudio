import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import type { AppDatabase } from '../../database/index.js';
import type { Job, Project, ProjectStatus } from '../../database/types.js';
import { errorMessage } from '../../utils/errors.js';
import { newId } from '../../utils/paths.js';
import { extractAudio } from '../media/ffmpeg.js';
import { buildSourceCues } from '../subtitles/segmenter.js';
import { fixTiming } from '../subtitles/layout.js';
import type { Cue, TranscriptSegment } from '../subtitles/types.js';
import { WorkerClient } from '../transcription/client.js';
import { saveProjectOutput } from '../export/output.js';
import { writeProjectSubtitles } from '../export/subtitle-files.js';
import { NllbTranslationProvider } from '../translation/nllb.js';
import { NONCOMMERCIAL_DISABLED_MESSAGE } from '../translation/policy.js';
import { OllamaTranslationProvider } from '../translation/ollama.js';
import type { TranslationProvider } from '../translation/provider.js';
import type { SettingsService } from '../settings/service.js';
import { subtitleRules } from '../settings/schema.js';
import type { TranscribeResult } from '../transcription/client.js';

const POLL_MS = 1500;
const MAX_ATTEMPTS = 2;

export interface ProcessOptions {
  sourceLanguage?: string;
  model?: string;
  provider?: string;
  targetLanguage?: string;
}

export class QueueRunner {
  private running = new Map<string, AbortController>();
  private paused = false;
  private stopped = false;
  private lowMemory = false;
  /** Memória disponível em bytes; substituível em testes. */
  freeMemory: () => number = () => os.freemem();
  private readonly worker: WorkerClient;

  constructor(
    private readonly config: AppConfig,
    private readonly db: AppDatabase,
    private readonly settings: SettingsService,
    private readonly log: FastifyBaseLogger,
  ) {
    this.worker = new WorkerClient(config, log);
  }

  getWorker(): WorkerClient {
    return this.worker;
  }

  start() {
    const recovered = this.db.jobs.requeueInterrupted();
    if (recovered > 0) this.log.warn({ recovered }, 'jobs interrompidos reenfileirados');
    // Projetos que estavam em etapa ativa voltam para a fila visualmente.
    for (const p of this.db.projects.list({ status: ['preparing_audio', 'transcribing', 'translating', 'syncing', 'exporting'] }).items) {
      this.db.projects.update(p.id, { status: 'queued', stageMessage: 'Retomado após reinício', progress: 0 });
    }
    void this.loop();
  }

  stop() {
    this.stopped = true;
    for (const [, ac] of this.running) ac.abort();
  }

  isPaused() {
    return this.paused;
  }

  setPaused(v: boolean) {
    this.paused = v;
  }

  runningCount() {
    return this.running.size;
  }

  /** Verdadeiro quando novos jobs estão retidos por pouca memória livre. */
  isLowMemory() {
    return this.lowMemory;
  }

  /** Enfileira um projeto. Retorna false se já houver job ativo. */
  enqueue(projectId: string, options: ProcessOptions): Job | null {
    if (this.db.jobs.activeForProject(projectId)) return null;
    const job = this.db.jobs.create({ id: newId(), projectId, type: 'process', options: options as Record<string, unknown> });
    this.db.projects.update(projectId, {
      status: 'queued', error: null, progress: 0, stageMessage: 'Na fila de processamento',
      processingStartedAt: null, processingFinishedAt: null,
    });
    return job;
  }

  /** Enfileira o salvamento do vídeo legendado em "Meus Projetos" (sobrescreve o anterior). */
  enqueueExport(projectId: string): Job | null {
    if (this.db.jobs.activeForProject(projectId)) return null;
    const job = this.db.jobs.create({ id: newId(), projectId, type: 'export', options: {} });
    this.db.projects.update(projectId, { status: 'queued', error: null, progress: 0, stageMessage: 'Aguardando para salvar o vídeo' });
    return job;
  }

  cancelProject(projectId: string): boolean {
    const job = this.db.jobs.activeForProject(projectId);
    if (!job) return false;
    if (job.status === 'queued') {
      this.db.jobs.update(job.id, { status: 'cancelled', finishedAt: new Date().toISOString() });
      this.db.projects.update(projectId, { status: 'cancelled', stageMessage: 'Cancelado na fila' });
      return true;
    }
    this.running.get(job.id)?.abort();
    return true;
  }

  private async loop() {
    while (!this.stopped) {
      try {
        await this.tick();
      } catch (err) {
        this.log.error({ err }, 'erro no loop da fila');
      }
      await delay(POLL_MS);
    }
  }

  /** Uma iteração da fila; retorna o job iniciado (ou null). */
  async tick(): Promise<Job | null> {
    const settings = this.settings.get();
    if (this.paused || this.running.size >= settings.performance.concurrency) return null;
    const job = this.db.jobs.nextQueued();
    if (!job) return null;
    // Não inicia novos jobs com pouca memória livre; os que já rodam continuam (ENG-004).
    const lowMemory = this.freeMemory() < settings.performance.pauseOnLowMemoryMb * 1024 * 1024;
    if (lowMemory !== this.lowMemory) {
      this.lowMemory = lowMemory;
      if (lowMemory) this.log.warn({ limitMb: settings.performance.pauseOnLowMemoryMb }, 'pouca memória livre: novos jobs aguardando');
    }
    if (lowMemory) return null;
    const ac = new AbortController();
    this.running.set(job.id, ac);
    // Nenhuma falha de um job pode virar rejeição não tratada (derrubaria o processo).
    void this.execute(job, ac.signal)
      .catch((err) => this.log.error({ err, project: job.projectId, job: job.id }, 'falha ao finalizar job'))
      .finally(() => this.running.delete(job.id));
    return job;
  }

  private async execute(job: Job, signal: AbortSignal) {
    const startedAt = new Date().toISOString();
    this.db.jobs.update(job.id, { status: 'running', startedAt, attempts: job.attempts + 1 });
    const project = this.db.projects.get(job.projectId);
    if (!project) {
      this.db.jobs.update(job.id, { status: 'failed', error: 'projeto removido', finishedAt: new Date().toISOString() });
      return;
    }
    if (job.type === 'export') return this.executeExport(job, project, signal);
    try {
      await this.pipeline(project, job, signal);
      const finishedAt = new Date().toISOString();
      this.db.jobs.update(job.id, { status: 'completed', finishedAt });
      this.db.projects.update(project.id, {
        status: 'awaiting_review', progress: 1, stageMessage: 'Legendas prontas para revisão',
        processingFinishedAt: finishedAt, error: null,
      });
      // Salva automaticamente o vídeo legendado na pasta "Meus Projetos".
      this.enqueueExport(project.id);
    } catch (err) {
      // Projeto excluído durante o processamento: o cascade já removeu o job.
      if (!this.db.projects.get(project.id)) return;
      const cancelled = err instanceof Error && err.name === 'AbortError';
      const finishedAt = new Date().toISOString();
      const retry = !cancelled && job.attempts + 1 < MAX_ATTEMPTS;
      this.db.jobs.update(job.id, {
        status: cancelled ? 'cancelled' : retry ? 'queued' : 'failed',
        error: errorMessage(err).slice(0, 500), finishedAt, startedAt: retry ? null : startedAt,
      });
      this.db.projects.update(project.id, {
        status: cancelled ? 'cancelled' : retry ? 'queued' : 'failed',
        stageMessage: cancelled ? 'Processamento cancelado' : retry ? 'Tentando novamente' : 'Falha no processamento',
        error: cancelled ? null : errorMessage(err).slice(0, 500),
        processingFinishedAt: finishedAt,
      });
      if (!cancelled) this.log.error({ err, project: project.id }, 'pipeline falhou');
    }
  }

  private async executeExport(job: Job, project: Project, signal: AbortSignal) {
    try {
      // A flag é zerada no início: edições feitas durante a renderização a religam
      // e continuam aparecendo como pendentes ao final.
      this.db.projects.update(project.id, { unsavedChanges: false });
      this.setStage(project, 'exporting', 0.01, 'Salvando vídeo legendado');
      const result = await saveProjectOutput({
        config: this.config,
        project,
        segments: this.db.segments.listByProject(project.id),
        rules: subtitleRules(this.settings.get()),
        signal,
        log: this.log,
        onProgress: (f) => this.setStage(project, 'exporting', f, 'Salvando vídeo legendado'),
      });
      const finishedAt = new Date().toISOString();
      this.db.jobs.update(job.id, { status: 'completed', finishedAt });
      this.db.projects.update(project.id, {
        status: 'completed', progress: 1, error: null,
        stageMessage: result.video ? 'Vídeo salvo em Meus Projetos' : 'Legendas salvas em Meus Projetos',
        outputFolder: result.folder, outputVideo: result.video, videoSavedAt: finishedAt,
      });
    } catch (err) {
      if (!this.db.projects.get(project.id)) return;
      const cancelled = err instanceof Error && err.name === 'AbortError';
      this.db.jobs.update(job.id, {
        status: cancelled ? 'cancelled' : 'failed', error: errorMessage(err).slice(0, 500), finishedAt: new Date().toISOString(),
      });
      // As legendas continuam íntegras: o projeto volta para revisão com a mensagem de erro.
      this.db.projects.update(project.id, {
        status: 'awaiting_review', progress: 1, unsavedChanges: true,
        stageMessage: cancelled ? 'Salvamento cancelado' : 'Falha ao salvar o vídeo',
        error: cancelled ? null : errorMessage(err).slice(0, 500),
      });
      if (!cancelled) this.log.error({ err, project: project.id }, 'salvamento do vídeo falhou');
    }
  }

  private setStage(project: Project, status: ProjectStatus, progress: number, message: string) {
    this.db.projects.update(project.id, { status, progress, stageMessage: message });
  }

  private async pipeline(project: Project, job: Job, signal: AbortSignal) {
    const settings = this.settings.get();
    const opts = job.options as ProcessOptions;
    const rules = subtitleRules(settings);
    const dir = path.join(this.config.paths.projects, project.id);
    const mediaPath = path.join(dir, project.storedFilename);
    const audioPath = path.join(dir, 'audio.wav');
    const transcriptPath = path.join(dir, 'transcript.json');
    const targetLanguage = opts.targetLanguage ?? project.targetLanguage;
    const requestedSource = opts.sourceLanguage ?? project.sourceLanguage;

    this.db.projects.update(project.id, {
      processingStartedAt: new Date().toISOString(), sourceLanguage: requestedSource, targetLanguage,
    });

    // 1) Áudio
    if (!fs.existsSync(audioPath)) {
      this.setStage(project, 'preparing_audio', 0.01, 'Extraindo áudio');
      await extractAudio(this.config.ffmpegBin, mediaPath, audioPath, project.durationSec,
        (f) => this.setStage(project, 'preparing_audio', 0.01 + f * 0.04, 'Extraindo áudio'), signal, this.log);
    }
    this.throwIfAborted(signal);

    // 2) Transcrição
    let result: TranscribeResult;
    if (fs.existsSync(transcriptPath)) {
      result = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
    } else {
      this.setStage(project, 'transcribing', 0.05, 'Transcrevendo');
      const model = opts.model ?? project.transcriptionModel ?? settings.transcription.model;
      result = await this.worker.transcribe({
        audio_path: audioPath, model, language: requestedSource,
        device: settings.transcription.device,
        compute_type: settings.transcription.computeType,
        threads: settings.transcription.threads,
        beam_size: settings.transcription.beamSize,
        vad: settings.transcription.vad,
        condition_on_previous_text: settings.transcription.conditionOnPreviousText,
      }, signal, (f, m) => this.setStage(project, 'transcribing', 0.05 + f * 0.6, m || 'Transcrevendo'));
      fs.writeFileSync(transcriptPath, JSON.stringify(result));
    }
    const sourceLanguage = requestedSource === 'auto' ? result.language : requestedSource;
    this.db.projects.update(project.id, {
      detectedLanguage: result.language,
      languageProbability: result.language_probability,
      durationSec: result.duration || project.durationSec,
      transcriptionModel: result.model,
    });
    this.throwIfAborted(signal);

    // 3) Cues de origem
    const cues = buildSourceCues(result.segments as TranscriptSegment[], rules);
    if (!cues.length) {
      throw new Error('Nenhuma fala detectada no áudio');
    }

    // 4) Tradução
    const isSameLanguage = (a: string, b: string) => a.split('-')[0] === b.split('-')[0];
    if (isSameLanguage(sourceLanguage, targetLanguage)) {
      cues.forEach((c) => { c.translatedText = ''; });
      this.db.projects.update(project.id, { translationProvider: 'none', targetLanguage });
      this.setStage(project, 'translating', 0.7, 'Idioma de origem igual ao destino — tradução ignorada');
    } else {
      this.setStage(project, 'translating', 0.65, 'Traduzindo');
      // project.translationProvider só registra o último tradutor usado: reutilizá-lo aqui prendia o
      // projeto ao tradutor que falhou, ignorando a troca feita nas Configurações.
      const provider = this.resolveProvider(opts.provider ?? settings.translation.provider, settings);
      this.db.projects.update(project.id, { translationProvider: provider.id, targetLanguage });
      await provider.translateCues(cues, sourceLanguage, targetLanguage, {
        signal,
        onProgress: (f, m) => this.setStage(project, 'translating', 0.65 + f * 0.25, m || 'Traduzindo'),
      });
    }
    this.throwIfAborted(signal);

    // 5) Sincronização e gravação
    this.setStage(project, 'syncing', 0.92, 'Sincronizando legendas');
    const mediaMs = project.durationSec ? Math.round(project.durationSec * 1000) : (result.duration ? Math.round(result.duration * 1000) : null);
    const timed = fixTiming(cues, rules, mediaMs);
    this.persistSegments(project.id, timed);
    writeProjectSubtitles(dir, { name: project.name, targetLanguage }, timed, rules, sourceLanguage);
    if (settings.general.autoCleanupAudio) {
      fs.rm(audioPath, { force: true }, () => {});
    }
    this.setStage(project, 'syncing', 0.98, 'Finalizando');
  }

  /**
   * Provedor explícito do pedido; valores desconhecidos usam o das configurações —
   * antes caíam no NLLB em silêncio.
   */
  private resolveProvider(id: string, settings: ReturnType<SettingsService['get']>): TranslationProvider {
    const chosen = id === 'ollama' || id === 'nllb' ? id : settings.translation.provider;
    if (chosen === 'ollama') {
      return new OllamaTranslationProvider(this.config.ollamaUrl, settings.translation.ollamaModel, this.config.ollamaTimeoutMs);
    }
    if (!this.config.allowNonCommercialModels) throw new Error(NONCOMMERCIAL_DISABLED_MESSAGE);
    return new NllbTranslationProvider(this.worker);
  }

  private persistSegments(projectId: string, cues: Cue[]) {
    this.db.segments.replaceForProject(projectId, cues.map((c, i) => ({
      id: newId(), idx: i, startMs: c.startMs, endMs: c.endMs,
      sourceText: c.sourceText, translatedText: c.translatedText,
      speaker: c.speaker ?? null, confidence: c.confidence, lowConfidence: c.lowConfidence,
      reviewStatus: 'pending' as const,
    })));
  }


  private throwIfAborted(signal: AbortSignal) {
    if (signal.aborted) throw new DOMException('cancelado', 'AbortError');
  }
}

