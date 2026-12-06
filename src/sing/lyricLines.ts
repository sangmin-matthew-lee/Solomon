// Karaoke lyric lines for Sing Along: the chosen part's syllables grouped into short phrase
// lines, each syllable with the ticks over which it is "filled" while singing.
import { kid, kids } from '../edit/measure';
import type { SingTarget } from './targets';

/** A line covers at most this many measures (play-order positions)... */
export const LINE_MEASURES = 2;
/** ...unless the remainder up to the next rest is this short: then it stays on the line ("오셨 | 네" → "오셨네"). */
export const SHORT_TAIL = 2;

export interface LyricPart {
  text: string;
  /** what follows the syllable inside the line: '' (same word) or ' ' */
  sep: string;
  /** ticks: from the syllable's note to the next syllable (melismas included) */
  start: number;
  end: number;
}

export interface LyricLine {
  start: number;
  end: number;
  parts: LyricPart[];
}

/** syllabic value per verse for every note id (`begin`, `middle`, `end`, `single`, or ''). */
export function syllabicMap(doc: Document): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of Array.from(doc.getElementsByTagName('note'))) {
    const id = n.getAttribute('id');
    if (!id) continue;
    const per: string[] = [];
    for (const l of kids(n, 'lyric')) {
      const v = Number(l.getAttribute('number')) || 1;
      per[v - 1] = kid(l, 'syllabic')?.textContent ?? 'single';
    }
    if (per.length) out.set(id, Array.from(per, (x) => x ?? ''));
  }
  return out;
}

const HANGUL_END = /[가-힣]$/;
const HANGUL_START = /^[가-힣]/;

/**
 * Korean lyrics are stored one syllable per note, and their hyphens do not mark words (old NWC
 * files hyphenate across lines and between words), so Hangul syllables are simply joined.
 * Other text follows the usual rule: no space after "begin"/"middle".
 */
function separator(text: string, syllabic: string, next: string): string {
  if (HANGUL_END.test(text) && HANGUL_START.test(next)) return '';
  return syllabic === 'begin' || syllabic === 'middle' ? '' : ' ';
}

/** Break at a rest or after LINE_MEASURES measures, whichever comes first; lines without words are dropped. */
export function buildLyricLines(targets: SingTarget[], syllabic: Map<string, string[]>): LyricLine[] {
  const groups: SingTarget[][] = [];
  let cur: SingTarget[] = [];
  for (const t of targets) {
    const prev = cur[cur.length - 1];
    if (prev && (t.start > prev.start + prev.duration || t.pos >= cur[0].pos + LINE_MEASURES)) {
      groups.push(cur);
      cur = [];
    }
    cur.push(t);
  }
  if (cur.length) groups.push(cur);
  // a short tail cut off by the measure limit (no rest before it) joins the previous line
  for (let i = groups.length - 1; i > 0; i--) {
    const prev = groups[i - 1];
    const last = prev[prev.length - 1];
    const tail = groups[i];
    const words = tail.filter((t) => t.lyric.trim()).length;
    const continues = tail[0].start === last.start + last.duration;
    const endsAtRest = !groups[i + 1] || groups[i + 1][0].start > tail[tail.length - 1].start + tail[tail.length - 1].duration;
    if (continues && endsAtRest && words <= SHORT_TAIL) {
      groups[i - 1] = prev.concat(tail);
      groups.splice(i, 1);
    }
  }

  const lines: LyricLine[] = [];
  for (const g of groups) {
    const end = g[g.length - 1].start + g[g.length - 1].duration;
    const sung = g.filter((t) => t.lyric.trim());
    if (!sung.length) continue;
    const parts = sung.map((t, i): LyricPart => {
      const next = sung[i + 1];
      const text = t.lyric.trim();
      const syl = syllabic.get(t.noteId)?.[t.verse - 1] ?? 'single';
      return { text, sep: next ? separator(text, syl, next.lyric.trim()) : '', start: t.start, end: next ? next.start : end };
    });
    lines.push({ start: g[0].start, end, parts });
  }
  return lines;
}
