import type { FastifyBaseLogger } from 'fastify';
import { runProcess } from '../../services/process.js';
import { AppError, errorMessage } from '../../utils/errors.js';

export const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v']);
export const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg']);
export const SUPPORTED_EXTENSIONS = new Set([...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS]);

const EXPECTED_FORMAT_TOKENS = new Set([
  'mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2', 'matroska', 'webm', 'avi', 'mp3', 'wav', 'ogg', 'flac', 'aac',
]);

export interface ProbeResult {
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  container: string | null;
}

export async function probeFile(ffprobeBin: string, filePath: string, log: FastifyBaseLogger): Promise<ProbeResult> {
  const lines: string[] = [];
  let res: Awaited<ReturnType<typeof runProcess>>;
  try {
    res = await runProcess(ffprobeBin, {
      args: ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      onStdoutLine: (line) => lines.push(line),
      maxStdoutLines: 100_000,
    }, log);
  } catch (err) {
    throw new AppError(503, 'ffprobe_unavailable', `ffprobe não pôde ser executado: ${errorMessage(err)}`);
  }
  if (res.code !== 0) {
    throw new AppError(400, 'unreadable_media', `Arquivo de mídia inválido ou malformado: ${res.stderrTail.slice(0, 300)}`);
  }
  let parsed: { format?: { duration?: string; format_name?: string }; streams?: { codec_type?: string; width?: number; height?: number }[] };
  try {
    parsed = JSON.parse(lines.join('\n'));
  } catch {
    throw new AppError(400, 'unreadable_media', 'Não foi possível ler os metadados do arquivo');
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video' && (s.width ?? 0) > 0);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const container = parsed.format?.format_name ?? null;
  const duration = Number(parsed.format?.duration);
  return {
    durationSec: Number.isFinite(duration) ? duration : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    hasVideo: !!video,
    hasAudio: !!audio,
    container,
  };
}

/** Valida extensão declarada e conteúdo real (via ffprobe). */
export function validateImport(ext: string, probe: ProbeResult): void {
  const e = ext.replace('.', '');
  if (!SUPPORTED_EXTENSIONS.has(e)) {
    throw new AppError(400, 'unsupported_extension', `Formato não suportado: .${e}`);
  }
  const tokens = (probe.container ?? '').split(',');
  if (probe.container && !tokens.some((t) => EXPECTED_FORMAT_TOKENS.has(t))) {
    throw new AppError(400, 'unsupported_container', `Contêiner não reconhecido: ${probe.container}`);
  }
  if (!probe.hasAudio) {
    throw new AppError(400, 'no_audio', 'O arquivo não contém faixa de áudio para transcrever');
  }
}
