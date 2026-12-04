import fs from 'node:fs';
import type { SubtitleCue } from '../shared/types.ts';
import { getProjectSubdir, resolveSafePath } from './storage.ts';

export function formatSrtTime(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);

  const safeMs = ms >= 1000 ? 999 : ms;
  return (
    String(hours).padStart(2, '0') +
    ':' +
    String(minutes).padStart(2, '0') +
    ':' +
    String(seconds).padStart(2, '0') +
    ',' +
    String(safeMs).padStart(3, '0')
  );
}

export function parseSrtTime(timeStr: string): number {
  const m = timeStr.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!m) return 0;
  return (
    Number(m[1]) * 3600 +
    Number(m[2]) * 60 +
    Number(m[3]) +
    Number(m[4]) / 1000
  );
}

/**
 * Splits Hindi/English narration text into readable 1-2 line subtitle segments
 * and distributes timestamps accurately across the real audio duration.
 */
export function buildSubtitleCuesFromScript(
  script: string,
  totalDurationSec: number
): SubtitleCue[] {
  const cleaned = script
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  // Split into natural sentence/clause segments first
  const rawSentences = cleaned
    .match(/[^।.?!]+[।.?!]*/g)
    ?.map((s) => s.trim())
    .filter(Boolean) || [cleaned];

  const segments: string[] = [];
  const maxCueChars = 76; // ~2 comfortable lines of 38 chars for Hindi Devanagari

  for (const sentence of rawSentences) {
    if (sentence.length <= maxCueChars) {
      segments.push(sentence);
      continue;
    }

    // Split longer sentences at commas or spaces cleanly
    const words = sentence.split(/\s+/);
    let current = '';
    for (const word of words) {
      if ((current + ' ' + word).trim().length > maxCueChars && current.trim()) {
        segments.push(current.trim());
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current.trim()) segments.push(current.trim());
  }

  // Merge tiny trailing fragments (<14 chars) into previous cue if it still fits
  const mergedSegments: string[] = [];
  for (const seg of segments) {
    if (
      mergedSegments.length > 0 &&
      seg.length < 16 &&
      mergedSegments[mergedSegments.length - 1].length + seg.length + 1 <= 90
    ) {
      mergedSegments[mergedSegments.length - 1] += ` ${seg}`;
    } else {
      mergedSegments.push(seg);
    }
  }

  // Compute spoken weight (characters + punctuation pause bonus)
  const weights = mergedSegments.map((seg) => {
    const base = Math.max(8, seg.length);
    const endPause = /[।.?!]$/.test(seg) ? 8 : /[,;:]$/.test(seg) ? 4 : 1;
    return base + endPause;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const duration = Math.max(3, totalDurationSec);

  let cursor = 0;
  return mergedSegments.map((seg, idx) => {
    const segDur = (weights[idx] / totalWeight) * duration;
    const start = cursor;
    const end = idx === mergedSegments.length - 1 ? duration : Math.min(duration, cursor + segDur);
    cursor = end;

    // Wrap into max 2 balanced lines for cinematic broadcast readability
    const wrapped = wrapSubtitleTwoLines(seg, 42);
    return {
      index: idx + 1,
      startTime: formatSrtTime(start),
      endTime: formatSrtTime(Math.max(start + 0.35, end - 0.05)),
      text: wrapped,
    };
  });
}

function wrapSubtitleTwoLines(text: string, lineLimit: number): string {
  if (text.length <= lineLimit) return text;
  const words = text.split(/\s+/);
  const mid = Math.ceil(text.length / 2);
  let line1 = '';
  let line2 = '';

  for (const word of words) {
    if (!line2 && (line1.length === 0 || (line1 + ' ' + word).length <= Math.max(lineLimit, mid + 6))) {
      line1 = line1 ? `${line1} ${word}` : word;
    } else {
      line2 = line2 ? `${line2} ${word}` : word;
    }
  }
  return line2 ? `${line1}\n${line2}` : line1;
}

export function serializeSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, idx) => {
      const num = idx + 1;
      const start = cue.startTime.trim();
      const end = cue.endTime.trim();
      const body = cue.text.trim();
      return `${num}\n${start} --> ${end}\n${body}`;
    })
    .join('\n\n') + '\n';
}

export function writeChapterSrt(
  projectId: string,
  chapterIndex: number,
  cues: SubtitleCue[]
): { subtitleFile: string; fullPath: string } {
  const subtitleFile = `ch${String(chapterIndex).padStart(2, '0')}.srt`;
  const dir = getProjectSubdir(projectId, 'subtitles');
  const fullPath = resolveSafePath(dir, subtitleFile);
  // Write UTF-8 with BOM so Windows players & editors display Hindi Devanagari flawlessly
  fs.writeFileSync(fullPath, '\uFEFF' + serializeSrt(cues), 'utf-8');
  return { subtitleFile, fullPath };
}
