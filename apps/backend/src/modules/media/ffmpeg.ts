import type { FastifyBaseLogger } from 'fastify';
import { runProcess } from '../../services/process.js';
import { AppError } from '../../utils/errors.js';

const PROGRESS_RE = /out_time_ms=(\d+)/;

/**
 * Extrai o áudio para WAV 16kHz mono, formato de entrada do Whisper.
 * -vn remove vídeo; -y sobrescreve; saída somente em diretório temporário interno.
 */
export async function extractAudio(
  ffmpegBin: string,
  inputPath: string,
  outputPath: string,
  durationSec: number | null,
  onProgress: (fraction: number) => void,
  signal: AbortSignal | undefined,
  log: FastifyBaseLogger,
): Promise<void> {
  const res = await runProcess(ffmpegBin, {
    args: [
      '-hide_banner', '-nostdin', '-y',
      '-i', inputPath,
      '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le',
      '-progress', 'pipe:1', '-nostats',
      outputPath,
    ],
    signal,
    onStdoutLine: (line) => {
      const m = PROGRESS_RE.exec(line);
      if (m && durationSec && durationSec > 0) {
        const sec = Number(m[1]) / 1_000_000;
        onProgress(Math.min(0.99, sec / durationSec));
      }
    },
    maxStdoutLines: 200_000,
  }, log);
  if (res.code !== 0) {
    throw new AppError(500, 'audio_extract_failed', `Falha ao extrair áudio: ${res.stderrTail.slice(0, 400)}`);
  }
}

export async function ffmpegVersion(ffmpegBin: string, log: FastifyBaseLogger): Promise<string | null> {
  try {
    const lines: string[] = [];
    await runProcess(ffmpegBin, { args: ['-version'], onStdoutLine: (l) => lines.push(l), maxStdoutLines: 5 }, log);
    return lines[0] ?? null;
  } catch {
    return null;
  }
}
