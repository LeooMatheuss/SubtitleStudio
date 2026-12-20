import fs from 'node:fs';
import type { Project } from '../../database/types.js';
import { fileLanguage } from '../../utils/languages.js';
import { safeJoin } from '../../utils/paths.js';
import { toSrt } from '../subtitles/srt.js';
import { toVtt } from '../subtitles/vtt.js';
import type { Cue, SubtitleRules } from '../subtitles/types.js';

/**
 * Grava as legendas internas do projeto (`storage/projects/<id>/`):
 * com tradução → `<nome>.<destino>.srt|vtt` + `<nome>.<origem>.srt`; sem tradução → `<nome>.<origem>.srt|vtt`.
 * Os cues já devem estar com tempos ajustados (`fixTiming`). Todo caminho passa por `safeJoin`
 * e os idiomas por lista branca, pois vêm de dados persistidos (SEC-001).
 */
export function writeProjectSubtitles(
  dir: string,
  project: Pick<Project, 'name' | 'targetLanguage'>,
  cues: Cue[],
  rules: SubtitleRules,
  sourceLanguage: string | null | undefined,
): string[] {
  const src = fileLanguage(sourceLanguage);
  const tgt = fileLanguage(project.targetLanguage);
  const written: string[] = [];
  const write = (file: string, content: string) => {
    fs.writeFileSync(safeJoin(dir, file), content);
    written.push(file);
  };
  if (cues.some((c) => c.translatedText)) {
    write(`${project.name}.${tgt}.srt`, toSrt(cues, rules, 'translated'));
    write(`${project.name}.${tgt}.vtt`, toVtt(cues, rules, 'translated'));
    if (src !== tgt) write(`${project.name}.${src}.srt`, toSrt(cues, rules, 'original'));
  } else {
    write(`${project.name}.${src}.srt`, toSrt(cues, rules, 'original'));
    write(`${project.name}.${src}.vtt`, toVtt(cues, rules, 'original'));
  }
  return written;
}
