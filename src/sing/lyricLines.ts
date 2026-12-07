// Karaoke lyric lines for Sing Along: the chosen part's syllables grouped into short phrase
// lines, each syllable with the ticks over which it is "filled" while singing.
import { kid, kids } from '../edit/measure';
import type { SingTarget } from './targets';

/** A phrase ends after a syllable held this many beats or longer (melisma included), or at a rest. */
export const HELD_BEATS = 2;
/** Lines hold up to this many phrases and syllables; a phrase is cut after this many syllables. */
export const PHRASES_PER_LINE = 2;
export const MAX_LINE_SYLLABLES = 14;
export const MAX_PHRASE_SYLLABLES = 12;

/** Leader overrides per syllable note id: start a new line here, or keep it on the previous line. */
export type KaraokeBreaks = Record<string, 'break' | 'join'>;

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

/**
 * Karaoke lines from one voice's targets. Korean lyrics carry no word information, so lines are
 * built from phrases: a phrase ends after a held syllable or at a rest, and up to
 * PHRASES_PER_LINE phrases share a line with a space between them. The leader's `breaks` force a
 * line start ('break') or remove an automatic boundary ('join'). Lines without words are dropped.
 */
export function buildLyricLines(targets: SingTarget[], syllabic: Map<string, string[]>, ticksPerQuarter: number, breaks: KaraokeBreaks = {}): LyricLine[] {
  const sung: number[] = [];
  targets.forEach((t, i) => t.lyric.trim() && sung.push(i));
  if (!sung.length) return [];
  /** end of a syllable: its note plus any melisma notes, up to the next syllable */
  const endOf = (k: number) => {
    const stop = sung[k + 1] ?? targets.length;
    let end = targets[sung[k]].start;
    for (let i = sung[k]; i < stop; i++) end = Math.max(end, targets[i].start + targets[i].duration);
    return end;
  };
  /** a rest somewhere between syllable k and the next one */
  const restAfter = (k: number) => {
    const stop = sung[k + 1] ?? targets.length;
    for (let i = sung[k]; i < stop - 1; i++) if (targets[i + 1].start > targets[i].start + targets[i].duration) return true;
    return stop < targets.length && targets[stop].start > endOf(k);
  };

  // phrases: lists of syllable indexes (into `sung`), with a forced line start flag
  const phrases: { ks: number[]; hard: boolean }[] = [];
  for (let k = 0; k < sung.length; k++) {
    const t = targets[sung[k]];
    const mark = breaks[t.noteId];
    const cur = phrases[phrases.length - 1];
    let boundary = !cur;
    if (cur && mark !== 'join') {
      const prev = k - 1;
      const held = t.start - targets[sung[prev]].start >= HELD_BEATS * ticksPerQuarter;
      boundary = mark === 'break' || held || restAfter(prev) || cur.ks.length >= MAX_PHRASE_SYLLABLES;
    }
    if (boundary) phrases.push({ ks: [k], hard: mark === 'break' });
    else cur!.ks.push(k);
  }

  // pack phrases into lines
  const lines: LyricLine[] = [];
  let line: { phrases: number[][] } | null = null;
  const flush = () => {
    if (!line) return;
    const parts: LyricPart[] = [];
    line.phrases.forEach((ks, pi) =>
      ks.forEach((k, i) => {
        const t = targets[sung[k]];
        const text = t.lyric.trim();
        const lastOfLine = pi === line!.phrases.length - 1 && i === ks.length - 1;
        const nextText = i < ks.length - 1 ? targets[sung[ks[i + 1]]].lyric.trim() : null;
        const syl = syllabic.get(t.noteId)?.[t.verse - 1] ?? 'single';
        const sep = lastOfLine ? '' : nextText === null ? ' ' : separator(text, syl, nextText);
        parts.push({ text, sep, start: t.start, end: lastOfLine || nextText === null ? endOf(k) : targets[sung[k + 1]].start });
      }),
    );
    lines.push({ start: parts[0].start, end: parts[parts.length - 1].end, parts });
    line = null;
  };
  for (const ph of phrases) {
    const count = line ? line.phrases.reduce((n, p) => n + p.length, 0) : 0;
    if (line && (ph.hard || line.phrases.length >= PHRASES_PER_LINE || count + ph.ks.length > MAX_LINE_SYLLABLES)) flush();
    if (!line) line = { phrases: [] };
    line.phrases.push(ph.ks);
  }
  flush();
  return lines;
}
