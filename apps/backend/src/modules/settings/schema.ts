import { z } from 'zod';
import { DEFAULT_RULES, type SubtitleRules } from '../subtitles/types.js';
import { languageCodeSchema, sourceLanguageSchema } from '../../utils/languages.js';

export const settingsSchema = z.object({
  transcription: z.object({
    model: z.enum(['tiny', 'base', 'small', 'medium', 'large-v3']).default('small'),
    language: sourceLanguageSchema.default('auto'),
    device: z.enum(['auto', 'cpu', 'cuda']).default('auto'),
    computeType: z.enum(['auto', 'int8', 'int8_float16', 'float16']).default('auto'),
    threads: z.number().int().min(0).max(64).default(0), // 0 = automático
    beamSize: z.number().int().min(1).max(10).default(5),
    vad: z.boolean().default(true),
    conditionOnPreviousText: z.boolean().default(true),
  }).prefault({}),
  translation: z.object({
    targetLanguage: languageCodeSchema.default('pt-BR'),
    // Padrão com licença comercial: Ollama + Qwen 2.5 7B (Apache 2.0). O qwen2.5:3b usa a
    // "Qwen Research License" (não comercial) e o NLLB-200 é CC-BY-NC 4.0 (LIC-001).
    provider: z.enum(['nllb', 'ollama']).default('ollama'),
    ollamaModel: z.string().regex(/^[\w.:/-]{1,100}$/).default('qwen2.5:7b'),
  }).prefault({}),
  subtitles: z.object({
    maxLines: z.number().int().min(1).max(4).default(DEFAULT_RULES.maxLines),
    maxCharsPerLine: z.number().int().min(10).max(80).default(DEFAULT_RULES.maxCharsPerLine),
    minDurationMs: z.number().int().min(100).max(5000).default(DEFAULT_RULES.minDurationMs),
    maxDurationMs: z.number().int().min(500).max(20000).default(DEFAULT_RULES.maxDurationMs),
    gapMs: z.number().int().min(0).max(1000).default(DEFAULT_RULES.gapMs),
    maxCps: z.number().int().min(5).max(60).default(DEFAULT_RULES.maxCps),
  }).prefault({}),
  performance: z.object({
    concurrency: z.number().int().min(1).max(4).default(1),
    pauseOnLowMemoryMb: z.number().int().min(256).max(65536).default(1024),
  }).prefault({}),
  general: z.object({
    autoCleanupAudio: z.boolean().default(true),
  }).prefault({}),
});

export type AppSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = settingsSchema.parse({});

export const subtitleRules = (s: AppSettings): SubtitleRules => ({
  maxLines: s.subtitles.maxLines,
  maxCharsPerLine: s.subtitles.maxCharsPerLine,
  minDurationMs: s.subtitles.minDurationMs,
  maxDurationMs: s.subtitles.maxDurationMs,
  gapMs: s.subtitles.gapMs,
  maxCps: s.subtitles.maxCps,
});

export const LANGUAGE_OPTIONS: { code: string; label: string }[] = [
  { code: 'auto', label: 'Detectar automaticamente' },
  { code: 'en', label: 'Inglês' },
  { code: 'es', label: 'Espanhol' },
  { code: 'fr', label: 'Francês' },
  { code: 'de', label: 'Alemão' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: 'Japonês' },
  { code: 'ko', label: 'Coreano' },
  { code: 'zh', label: 'Chinês (simplificado)' },
  { code: 'ru', label: 'Russo' },
  { code: 'nl', label: 'Holandês' },
  { code: 'pl', label: 'Polonês' },
  { code: 'tr', label: 'Turco' },
  { code: 'ar', label: 'Árabe' },
  { code: 'hi', label: 'Hindi' },
  { code: 'sv', label: 'Sueco' },
  { code: 'uk', label: 'Ucraniano' },
  { code: 'vi', label: 'Vietnamita' },
  { code: 'id', label: 'Indonésio' },
  { code: 'th', label: 'Tailandês' },
];
