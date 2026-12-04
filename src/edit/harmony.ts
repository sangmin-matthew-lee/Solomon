// Chord symbols: parse text like "Am7/G", write <harmony>, and turn chords into pitches for playback.

import type { HarmonyEvent, Pitch } from '../model/types';
import { kid, readMeasure, writeMeasure } from './measure';
import { EditError, locate, type EditResult } from './ops';

/** Chord suffix → MusicXML kind and the intervals (semitones above the root) it sounds. */
const KINDS: { re: RegExp; kind: string; text: string; tones: number[] }[] = [
  { re: /^(maj7|M7|Δ7?)$/, kind: 'major-seventh', text: 'maj7', tones: [0, 4, 7, 11] },
  { re: /^(m7b5|ø7?|-7b5)$/, kind: 'half-diminished', text: 'm7b5', tones: [0, 3, 6, 10] },
  { re: /^(m7|min7|-7)$/, kind: 'minor-seventh', text: 'm7', tones: [0, 3, 7, 10] },
  { re: /^(mM7|m\(maj7\)|mmaj7)$/, kind: 'major-minor', text: 'mM7', tones: [0, 3, 7, 11] },
  { re: /^(dim7|o7)$/, kind: 'diminished-seventh', text: 'dim7', tones: [0, 3, 6, 9] },
  { re: /^(dim|o)$/, kind: 'diminished', text: 'dim', tones: [0, 3, 6] },
  { re: /^(aug|\+)$/, kind: 'augmented', text: 'aug', tones: [0, 4, 8] },
  { re: /^(m6|min6)$/, kind: 'minor-sixth', text: 'm6', tones: [0, 3, 7, 9] },
  { re: /^(m9|min9)$/, kind: 'minor-ninth', text: 'm9', tones: [0, 3, 7, 10, 14] },
  { re: /^(m|min|-)$/, kind: 'minor', text: 'm', tones: [0, 3, 7] },
  { re: /^(maj9|M9)$/, kind: 'major-ninth', text: 'maj9', tones: [0, 4, 7, 11, 14] },
  { re: /^9$/, kind: 'dominant-ninth', text: '9', tones: [0, 4, 7, 10, 14] },
  { re: /^7$/, kind: 'dominant', text: '7', tones: [0, 4, 7, 10] },
  { re: /^6$/, kind: 'major-sixth', text: '6', tones: [0, 4, 7, 9] },
  { re: /^(sus4|sus)$/, kind: 'suspended-fourth', text: 'sus4', tones: [0, 5, 7] },
  { re: /^7sus4?$/, kind: 'suspended-fourth', text: '7sus4', tones: [0, 5, 7, 10] },
  { re: /^sus2$/, kind: 'suspended-second', text: 'sus2', tones: [0, 2, 7] },
  { re: /^(M|maj)?$/, kind: 'major', text: '', tones: [0, 4, 7] },
  { re: /^(add9|add2|2)$/, kind: 'major', text: 'add9', tones: [0, 4, 7, 14] },
];

export interface ParsedChord {
  root: { step: Pitch['step']; alter: number };
  bass: { step: Pitch['step']; alter: number } | null;
  kind: string;
  text: string;
}

const ROOT = /^([A-Ga-g])(#|♯|b|♭)?/;

function parseRoot(s: string): { step: Pitch['step']; alter: number; rest: string } | null {
  const m = ROOT.exec(s);
  if (!m) return null;
  const acc = m[2];
  return { step: m[1].toUpperCase() as Pitch['step'], alter: acc === '#' || acc === '♯' ? 1 : acc ? -1 : 0, rest: s.slice(m[0].length) };
}

/** Parse a chord symbol; null when it isn't one. Unknown suffixes keep their text with kind "other". */
export function parseChord(input: string): ParsedChord | null {
  const s = input.trim().replace(/\s+/g, '');
  const root = parseRoot(s);
  if (!root) return null;
  let suffix = root.rest;
  let bass: ParsedChord['bass'] = null;
  const slash = suffix.lastIndexOf('/');
  if (slash >= 0) {
    const b = parseRoot(suffix.slice(slash + 1));
    if (!b || b.rest) return null;
    bass = { step: b.step, alter: b.alter };
    suffix = suffix.slice(0, slash);
  }
  const k = KINDS.find((x) => x.re.test(suffix));
  return { root: { step: root.step, alter: root.alter }, bass, kind: k?.kind ?? 'other', text: k ? k.text : suffix };
}

export function chordLabel(h: Pick<HarmonyEvent, 'root' | 'bass' | 'kind' | 'text'>): string {
  const acc = (a: number) => (a > 0 ? '♯'.repeat(a) : '♭'.repeat(-a));
  const suffix = h.text || KINDS.find((k) => k.kind === h.kind)?.text || '';
  return `${h.root.step}${acc(h.root.alter)}${suffix}${h.bass ? `/${h.bass.step}${acc(h.bass.alter)}` : ''}`;
}

/** Tones of MusicXML kinds that chord entry never writes but imported files may use. */
const OTHER_KIND_TONES: Record<string, number[]> = {
  none: [], // N.C.
  'augmented-seventh': [0, 4, 8, 10],
  'dominant-11th': [0, 4, 7, 10, 14, 17],
  'dominant-13th': [0, 4, 7, 10, 14, 21],
  'major-11th': [0, 4, 7, 11, 14, 17],
  'major-13th': [0, 4, 7, 11, 14, 21],
  'minor-11th': [0, 3, 7, 10, 14, 17],
  'minor-13th': [0, 3, 7, 10, 14, 21],
  power: [0, 7],
  pedal: [0],
};

/** Intervals a chord sounds: its written suffix first (7sus4, add9 share a kind with others), then its kind. */
function chordTones(h: Pick<HarmonyEvent, 'kind' | 'text'>): number[] {
  if (h.kind === 'none') return [];
  const byText = h.text ? KINDS.find((k) => k.re.test(h.text.replace(/\s+/g, ''))) : undefined;
  if (byText) return byText.tones;
  return KINDS.find((k) => k.kind === h.kind)?.tones ?? OTHER_KIND_TONES[h.kind] ?? KINDS.find((k) => k.kind === 'major')!.tones;
}

/** Pitches (MIDI) of a chord for playback: close voicing around middle C, bass an octave below. N.C. → none. */
export function chordMidis(h: Pick<HarmonyEvent, 'root' | 'bass' | 'kind' | 'text'>): number[] {
  const tones = chordTones(h);
  if (!tones.length) return [];
  const semis: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pc = (r: { step: string; alter: number }) => (((semis[r.step] + r.alter) % 12) + 12) % 12;
  const root = 48 + pc(h.root); // C3..B3
  const upper = tones.map((t) => root + 12 + t);
  const bass = h.bass ? 36 + pc(h.bass) : root - 12;
  return [bass, ...upper];
}

function buildHarmony(doc: Document, c: ParsedChord, id: string): Element {
  const h = doc.createElement('harmony');
  h.setAttribute('id', id);
  const add = (parent: Element, name: string, text?: string) => {
    const e = doc.createElement(name);
    if (text !== undefined) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  const root = add(h, 'root');
  add(root, 'root-step', c.root.step);
  if (c.root.alter) add(root, 'root-alter', String(c.root.alter));
  const kind = add(h, 'kind', c.kind);
  kind.setAttribute('text', c.text);
  if (c.bass) {
    const bass = add(h, 'bass');
    add(bass, 'bass-step', c.bass.step);
    if (c.bass.alter) add(bass, 'bass-alter', String(c.bass.alter));
  }
  return h;
}

/** Set (or with empty text, remove) the chord symbol at the onset of note `noteId`. */
export function setChordAt(doc: Document, noteId: string, text: string): EditResult {
  const l = locate(doc, noteId);
  const c = readMeasure(l.measure);
  const ev = c.events.find((e) => e.els.includes(l.note));
  if (!ev) throw new EditError('no-note');
  const existing = c.items.filter((it) => it.el.tagName === 'harmony' && it.onset === ev.onset);
  c.items = c.items.filter((it) => !existing.includes(it));
  if (text.trim()) {
    const parsed = parseChord(text);
    if (!parsed) throw new EditError('not-representable');
    const id = existing[0]?.el.getAttribute('id') ?? `h${l.partIndex}_${Date.now().toString(36)}`;
    c.items.push({ onset: ev.onset, el: buildHarmony(doc, parsed, id) });
  }
  writeMeasure(l.measure, c);
  return { touched: [l.measureIndex], select: noteId };
}

/** Chord symbol text at a note's onset (for the edit box). */
export function chordAt(doc: Document, noteId: string): string {
  const l = locate(doc, noteId);
  const c = readMeasure(l.measure);
  const ev = c.events.find((e) => e.els.includes(l.note));
  const h = c.items.find((it) => it.el.tagName === 'harmony' && it.onset === ev?.onset)?.el;
  if (!h) return '';
  const r = kid(h, 'root');
  const b = kid(h, 'bass');
  const k = kid(h, 'kind');
  if (!r) return '';
  return chordLabel({
    root: { step: kid(r, 'root-step')!.textContent as Pitch['step'], alter: Number(kid(r, 'root-alter')?.textContent ?? 0) },
    bass: b ? { step: kid(b, 'bass-step')!.textContent as Pitch['step'], alter: Number(kid(b, 'bass-alter')?.textContent ?? 0) } : null,
    kind: k?.textContent ?? 'major',
    text: k?.getAttribute('text') ?? '',
  })
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b');
}
