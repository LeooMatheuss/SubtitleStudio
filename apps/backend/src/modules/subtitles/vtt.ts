import { cueTextForExport } from './layout.js';
import type { Cue, SubtitleRules } from './types.js';
import { msToVttTimestamp } from './types.js';

const escapeVtt = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toVtt(cues: Cue[], rules: SubtitleRules, kind: 'translated' | 'original' = 'translated'): string {
  const blocks: string[] = ['WEBVTT\n'];
  for (const cue of cues) {
    const text = cueTextForExport(cue, rules, kind);
    if (!text) continue;
    blocks.push(`${msToVttTimestamp(cue.startMs)} --> ${msToVttTimestamp(cue.endMs)}\n${escapeVtt(text)}`);
  }
  return blocks.join('\n\n') + '\n';
}
