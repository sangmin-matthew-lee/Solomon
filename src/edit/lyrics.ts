// Lyric editing on the draft MusicXML: set a syllable, hyphens, melisma, and copy between parts.

import type { Score } from '../model/types';
import { kid, kids } from './measure';
import { locate, partsOf } from './ops';

const BEFORE_LYRIC = ['play', 'listen'];

function lyricEl(note: Element, verse: number): Element | undefined {
  return kids(note, 'lyric').find((l) => (Number(l.getAttribute('number')) || 1) === verse);
}

export interface LyricInfo {
  text: string;
  hyphenAfter: boolean;
  extend: boolean;
}

export function getLyric(note: Element, verse: number): LyricInfo | null {
  const l = lyricEl(note, verse);
  if (!l) return null;
  const syl = kid(l, 'syllabic')?.textContent;
  return {
    text: kids(l, 'text')
      .map((t) => t.textContent ?? '')
      .join(' '),
    hyphenAfter: syl === 'begin' || syl === 'middle',
    extend: !!kid(l, 'extend'),
  };
}

/** Write (or clear, with empty text) one syllable. Syllabic values are fixed up afterwards. */
export function writeLyric(note: Element, verse: number, info: LyricInfo | null) {
  const doc = note.ownerDocument;
  let l = lyricEl(note, verse);
  if (!info || (!info.text && !info.extend)) {
    l?.remove();
    return;
  }
  if (!l) {
    l = doc.createElement('lyric');
    l.setAttribute('number', String(verse));
    // keep verses in order, and lyrics before <play>/<listen>
    const later = kids(note, 'lyric').find((x) => (Number(x.getAttribute('number')) || 1) > verse);
    note.insertBefore(l, later ?? kids(note).find((c) => BEFORE_LYRIC.includes(c.tagName)) ?? null);
  }
  while (l.firstChild) l.removeChild(l.firstChild);
  const syl = doc.createElement('syllabic');
  syl.textContent = info.hyphenAfter ? 'begin' : 'single';
  l.appendChild(syl);
  const t = doc.createElement('text');
  t.textContent = info.text;
  l.appendChild(t);
  if (info.extend) l.appendChild(doc.createElement('extend'));
}

/**
 * Notes that carry lyrics in a part/staff/voice, in order: pitched, not a tie continuation,
 * and only the first written note of a chord.
 */
export function sungNotes(score: Score, doc: Document, partId: string, staff: number, voice?: string): string[] {
  const out: string[] = [];
  const byId = new Map<string, Element>();
  for (const n of Array.from(doc.getElementsByTagName('note'))) byId.set(n.getAttribute('id') ?? '', n);
  for (const n of score.notes) {
    if (n.partId !== partId || n.staff !== staff || (voice && n.srcVoice !== voice) || !n.pitch || n.tieStop) continue;
    const el = byId.get(n.id);
    if (!el || kid(el, 'chord')) continue;
    out.push(n.id);
  }
  return out;
}

/** Set begin/middle/end/single on a lyric line from each syllable's "hyphen after" flag. */
export function fixSyllabic(doc: Document, ids: string[], verse: number) {
  let prevHyphen = false;
  for (const id of ids) {
    const note = locate(doc, id).note;
    const l = lyricEl(note, verse);
    const info = getLyric(note, verse);
    if (!l || !info || !info.text) {
      if (!info?.extend) prevHyphen = false;
      continue;
    }
    const syl = kid(l, 'syllabic');
    const v = prevHyphen ? (info.hyphenAfter ? 'middle' : 'end') : info.hyphenAfter ? 'begin' : 'single';
    if (syl) syl.textContent = v;
    prevHyphen = info.hyphenAfter;
  }
}

/** All verse numbers that appear in the score (at least [1]). */
export function versesIn(doc: Document): number[] {
  const set = new Set<number>([1]);
  for (const l of Array.from(doc.getElementsByTagName('lyric'))) set.add(Number(l.getAttribute('number')) || 1);
  return [...set].sort((a, b) => a - b);
}

export interface CopyTarget {
  partId: string;
  staff: number;
}

/**
 * Copy one verse from a source staff onto target staves, syllable by syllable in order
 * (tie continuations skipped). Returns measure labels where the number of sung notes differs.
 */
export function copyLyrics(
  doc: Document,
  score: Score,
  source: CopyTarget,
  targets: CopyTarget[],
  verse: number,
  range: { from: number; to: number } | null,
): { mismatched: string[]; touched: number[] } {
  const inRange = (id: string) => {
    const n = score.notes.find((x) => x.id === id)!;
    return !range || (n.measure >= range.from && n.measure <= range.to);
  };
  const measureOf = new Map(score.notes.map((n) => [n.id, n.measure]));
  const src = sungNotes(score, doc, source.partId, source.staff).filter(inRange);
  const syllables = src.map((id) => getLyric(locate(doc, id).note, verse)).filter((x): x is LyricInfo => !!x && !!x.text);
  const srcPerMeasure = countPer(src, measureOf);
  const mismatched = new Set<string>();
  const touched = new Set<number>();
  for (const t of targets) {
    const dst = sungNotes(score, doc, t.partId, t.staff).filter(inRange);
    const dstPer = countPer(dst, measureOf);
    for (const m of new Set([...srcPerMeasure.keys(), ...dstPer.keys()])) {
      if ((srcPerMeasure.get(m) ?? 0) !== (dstPer.get(m) ?? 0)) mismatched.add(score.measures[m]?.label ?? String(m + 1));
    }
    dst.forEach((id, i) => {
      writeLyric(locate(doc, id).note, verse, syllables[i] ?? null);
      touched.add(measureOf.get(id)!);
    });
    fixSyllabic(doc, dst, verse);
  }
  const order = (x: string) => Number(x) || 0;
  return { mismatched: [...mismatched].sort((a, b) => order(a) - order(b)), touched: [...touched] };
}

function countPer(ids: string[], measureOf: Map<string, number>) {
  const m = new Map<number, number>();
  for (const id of ids) m.set(measureOf.get(id)!, (m.get(measureOf.get(id)!) ?? 0) + 1);
  return m;
}

/** Staves that have notes, for lyric source/target pickers. */
export function staves(doc: Document, score: Score): (CopyTarget & { name: string })[] {
  const out: (CopyTarget & { name: string })[] = [];
  partsOf(doc).forEach((_, i) => {
    const part = score.parts[i];
    if (!part) return;
    for (let s = 1; s <= part.staves; s++) out.push({ partId: part.id, staff: s, name: part.staves > 1 ? `${part.name} ${s}` : part.name });
  });
  return out;
}
