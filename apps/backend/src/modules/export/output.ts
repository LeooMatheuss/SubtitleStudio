import fs from 'node:fs';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import type { Project, Segment } from '../../database/types.js';
import { runProcess } from '../../services/process.js';
import { AppError } from '../../utils/errors.js';
import { safeJoin, sanitizeDisplayName } from '../../utils/paths.js';
import { fileLanguage } from '../../utils/languages.js';
import { fixTiming } from '../subtitles/layout.js';
import { toSrt } from '../subtitles/srt.js';
import { toVtt } from '../subtitles/vtt.js';
import type { Cue, SubtitleRules } from '../subtitles/types.js';
import { toAss } from './ass.js';

/** Arquivo-marcador que identifica a qual projeto uma subpasta pertence. */
const MARKER = '.subtitle-studio';
const MP4_COPYABLE_AUDIO = new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac']);
const PROGRESS_RE = /out_time_ms=(\d+)/;

export interface SaveResult {
  folder: string;
  folderPath: string;
  video: string | null;
  files: string[];
}

/**
 * Resolve (ou cria) a subpasta do projeto em "Meus Projetos".
 * Usa o nome do vídeo; se já existir uma pasta de OUTRO projeto, acrescenta " (2)", " (3)"...
 */
export function resolveOutputFolder(outputRoot: string, project: Project): { name: string; dir: string } {
  fs.mkdirSync(outputRoot, { recursive: true });
  if (project.outputFolder) {
    const dir = safeJoin(outputRoot, project.outputFolder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, MARKER), project.id);
    return { name: project.outputFolder, dir };
  }
  const base = sanitizeDisplayName(project.name, 'Projeto').replace(/\.+$/, '').slice(0, 120) || 'Projeto';
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? base : `${base} (${i})`;
    const dir = safeJoin(outputRoot, name);
    const markerPath = path.join(dir, MARKER);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(markerPath, project.id);
      return { name, dir };
    }
    if (fs.existsSync(markerPath) && fs.readFileSync(markerPath, 'utf8').trim() === project.id) {
      return { name, dir };
    }
  }
  throw new AppError(500, 'output_folder_failed', 'Não foi possível criar a pasta do projeto');
}

export function segmentsToCues(segments: Segment[]): Cue[] {
  return segments.map((s) => ({
    startMs: s.startMs, endMs: s.endMs, sourceText: s.sourceText, translatedText: s.translatedText,
    confidence: s.confidence, lowConfidence: s.lowConfidence, speaker: s.speaker,
  }));
}

async function audioCodec(config: AppConfig, file: string, log: FastifyBaseLogger): Promise<string | null> {
  const lines: string[] = [];
  const res = await runProcess(config.ffprobeBin, {
    args: ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file],
    onStdoutLine: (l) => lines.push(l),
    maxStdoutLines: 5,
  }, log);
  return res.code === 0 ? (lines[0]?.trim() || null) : null;
}

/**
 * Salva o projeto na pasta visível: vídeo com legenda incorporada (sobrescreve o anterior
 * de forma atômica) + arquivos SRT/VTT. Projetos só de áudio salvam apenas as legendas.
 */
export async function saveProjectOutput(params: {
  config: AppConfig;
  project: Project;
  segments: Segment[];
  rules: SubtitleRules;
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  log: FastifyBaseLogger;
}): Promise<SaveResult> {
  const { config, project, segments, rules, signal, onProgress, log } = params;
  if (!segments.length) throw new AppError(400, 'no_segments', 'O projeto ainda não tem legendas para salvar');

  const projectDir = safeJoin(config.paths.projects, project.id);
  const sourcePath = safeJoin(projectDir, project.storedFilename);
  if (!fs.existsSync(sourcePath)) throw new AppError(404, 'source_missing', 'Arquivo de mídia do projeto não encontrado');

  const { name: folder, dir } = resolveOutputFolder(config.paths.output, project);
  const mediaMs = project.durationSec ? Math.round(project.durationSec * 1000) : null;
  const cues = fixTiming(segmentsToCues(segments), rules, mediaMs);
  const hasTranslation = cues.some((c) => c.translatedText);
  const srcLang = fileLanguage(project.detectedLanguage ?? project.sourceLanguage);
  const lang = hasTranslation ? fileLanguage(project.targetLanguage) : srcLang;
  const kind = hasTranslation ? 'translated' : 'original';
  const base = folder;

  const files: string[] = [];
  const writeText = (file: string, content: string) => {
    fs.writeFileSync(safeJoin(dir, file), content);
    files.push(file);
  };
  writeText(`${base}.${lang}.srt`, toSrt(cues, rules, kind));
  writeText(`${base}.${lang}.vtt`, toVtt(cues, rules, kind));
  if (hasTranslation && srcLang !== lang) writeText(`${base}.${srcLang}.srt`, toSrt(cues, rules, 'original'));

  if (!project.hasVideo) {
    onProgress?.(1);
    return { folder, folderPath: dir, video: null, files };
  }

  // ASS gerado no diretório interno do projeto (caminho seguro, sem caracteres especiais),
  // referenciado por nome relativo via cwd — evita problemas de escape no filtro do FFmpeg.
  const assName = 'burn.ass';
  fs.writeFileSync(path.join(projectDir, assName), toAss(cues, {
    width: project.width ?? 1920, height: project.height ?? 1080,
    style: project.subtitleStyle, rules, kind,
  }));

  const video = `${base} - legendado.mp4`;
  const finalPath = path.join(dir, video);
  const tmpPath = path.join(dir, `.${video}.tmp.mp4`);
  const codec = await audioCodec(config, sourcePath, log);
  const audioArgs = codec && MP4_COPYABLE_AUDIO.has(codec) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'];

  try {
    const res = await runProcess(config.ffmpegBin, {
      cwd: projectDir,
      args: [
        '-hide_banner', '-nostdin', '-y',
        '-i', sourcePath,
        '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', `ass=${assName}`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
        ...audioArgs,
        '-movflags', '+faststart',
        '-progress', 'pipe:1', '-nostats',
        tmpPath,
      ],
      signal,
      maxStdoutLines: 500_000,
      onStdoutLine: (line) => {
        const m = PROGRESS_RE.exec(line);
        if (m && mediaMs) onProgress?.(Math.min(0.99, Number(m[1]) / 1000 / mediaMs));
      },
    }, log);
    if (res.code !== 0) {
      throw new AppError(500, 'render_failed', `Falha ao gerar o vídeo legendado: ${res.stderrTail.slice(-400)}`);
    }
    // Substituição atômica: o vídeo anterior só é trocado quando o novo está completo.
    fs.renameSync(tmpPath, finalPath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
  files.unshift(video);
  onProgress?.(1);
  return { folder, folderPath: dir, video, files };
}
