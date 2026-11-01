import { cueTextForExport } from './layout.js';
import type { Cue, SubtitleRules } from './types.js';
import { msToSrtTimestamp } from './types.js';

export function toSrt(cues: Cue[], rules: SubtitleRules, kind: 'translated' | 'original' = 'translated'): string {
  const blocks: string[] = [];
  let n = 1;
  for (const cue of cues) {
    const text = cueTextForExport(cue, rules, kind);
    if (!text) continue;
    blocks.push(`${n++}\n${msToSrtTimestamp(cue.startMs)} --> ${msToSrtTimestamp(cue.endMs)}\n${text}`);
  }
  return blocks.join('\n\n') + '\n';
}
