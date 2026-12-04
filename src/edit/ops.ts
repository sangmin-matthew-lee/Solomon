// Note editing operations on the draft MusicXML document.
// Every op mutates `doc` in place and returns the measures it touched (for the proofreading flags).

import type { Pitch } from '../model/types';
import { pitchToMidi, STEPS } from '../model/pitch';
import {
  contextAt,
  isRestEvent,
  isTuplet,
  kid,
  kids,
  makeRest,
  measureLength,
  readMeasure,
  restEvents,
  setNoteDuration,
  typeFor,
  writeMeasure,
  type MEvent,
  type MeasureContent,
  type PartContext,
} from './measure';

export type EditErrorCode = 'past-barline' | 'tuplet' | 'not-representable' | 'no-note' | 'no-measure' | 'last-measure' | 'split-chord';
export class EditError extends Error {
  code: EditErrorCode;
  constructor(code: EditErrorCode) {
    super(code);
    this.code = code;
  }
}

export interface EditResult {
  touched: number[]; // measure indices
  select?: string; // note id to select afterwards
}

/** Input-mode cursor. `onset` is in the part's divisions. */
export interface Cursor {
  part: number;
  measure: number;
  staff: string;
  voice: string;
  onset: number;
}

const STEP_SEMIS: Record<Pitch['step'], number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// --- lookup -------------------------------------------------------------------------------

export const partsOf = (doc: Document) => kids(doc.documentElement, 'part');

interface Located {
  part: Element;
  partIndex: number;
  measure: Element;
  measureIndex: number;
  note: Element;
}

export function locate(doc: Document, id: string): Located {
  const note = doc.getElementById?.(id) ?? Array.from(doc.getElementsByTagName('note')).find((n) => n.getAttribute('id') === id);
  if (!note || note.tagName !== 'note') throw new EditError('no-note');
  const measure = note.parentElement!;
  const part = measure.parentElement!;
  const partIndex = partsOf(doc).indexOf(part);
  return { part, partIndex, measure, measureIndex: kids(part, 'measure').indexOf(measure), note };
}

function nextNoteId(part: Element, partIndex: number): () => string {
  let max = -1;
  const re = new RegExp(`^n${partIndex}_(\\d+)$`);
  for (const n of Array.from(part.getElementsByTagName('note'))) {
    const m = re.exec(n.getAttribute('id') ?? '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return () => `n${partIndex}_${++max}`;
}

// --- pitch spelling --------------------------------------------------------------------------

export function keyAlter(step: Pitch['step'], fifths: number): number {
  const order: Pitch['step'][] = fifths >= 0 ? ['F', 'C', 'G', 'D', 'A', 'E', 'B'] : ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
  let a = 0;
  for (let i = 0; i < Math.abs(fifths); i++) if (order[i % 7] === step) a += Math.sign(fifths);
  return a;
}

/** Spell a MIDI number: in-key spelling first, then the one closest to the key, ties by `prefer`. */
export function spellMidi(midi: number, fifths: number, prefer: 'sharp' | 'flat'): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  let best: { p: Pitch; score: number } | null = null;
  for (const step of STEPS) {
    for (let alter = -2; alter <= 2; alter++) {
      if ((((STEP_SEMIS[step] + alter) % 12) + 12) % 12 !== pc) continue;
      const ka = keyAlter(step, fifths);
      const diff = alter - ka;
      const score = Math.abs(diff) * 10 + Math.abs(alter) + (diff === 0 ? 0 : (prefer === 'sharp') === diff > 0 ? 0 : 0.5);
      const octave = Math.round((midi - STEP_SEMIS[step] - alter) / 12) - 1;
      if (!best || score < best.score) best = { p: { step, alter, octave }, score };
    }
  }
  return best!.p;
}

function readPitch(n: Element): Pitch | null {
  const p = kid(n, 'pitch');
  if (!p) return null;
  return {
    step: kid(p, 'step')!.textContent!.trim() as Pitch['step'],
    alter: Number(kid(p, 'alter')?.textContent ?? 0),
    octave: Number(kid(p, 'octave')!.textContent),
  };
}

function writePitch(n: Element, p: Pitch) {
  const doc = n.ownerDocument;
  kid(n, 'rest')?.remove();
  let pitch = kid(n, 'pitch');
  if (!pitch) {
    pitch = doc.createElement('pitch');
    const chord = kid(n, 'chord');
    const grace = kid(n, 'grace');
    const after = chord ?? grace;
    n.insertBefore(pitch, after ? after.nextSibling : n.firstChild);
  }
  while (pitch.firstChild) pitch.removeChild(pitch.firstChild);
  const add = (name: string, v: string) => {
    const e = doc.createElement(name);
    e.textContent = v;
    pitch.appendChild(e);
  };
  add('step', p.step);
  if (p.alter) add('alter', String(p.alter));
  add('octave', String(p.octave));
}

/** Octave for `step` (with `alter`) closest to a reference MIDI number. */
function nearestOctave(step: Pitch['step'], alter: number, refMidi: number): Pitch {
  let best: Pitch = { step, alter, octave: 4 };
  for (let o = 0; o <= 8; o++) {
    const p = { step, alter, octave: o };
    if (Math.abs(pitchToMidi(p) - refMidi) < Math.abs(pitchToMidi(best) - refMidi)) best = p;
  }
  return best;
}

// --- accidentals ------------------------------------------------------------------------------

const ACC: Record<number, string> = { [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };
const AFTER_ACCIDENTAL = ['time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play', 'listen'];

/** Recompute displayed accidentals in one measure from the key and earlier notes in the bar. */
export function recomputeAccidentals(measure: Element, fifths: number) {
  const state = new Map<string, number>();
  let keyNow = fifths;
  for (const el of kids(measure)) {
    if (el.tagName === 'attributes') {
      const f = kid(el, 'key') && kid(kid(el, 'key')!, 'fifths');
      if (f) {
        keyNow = Number(f.textContent);
        state.clear();
      }
      continue;
    }
    if (el.tagName !== 'note') continue;
    const p = readPitch(el);
    if (!p) continue;
    const staff = kid(el, 'staff')?.textContent ?? '1';
    const k = `${staff}:${p.step}${p.octave}`;
    const inEffect = state.has(k) ? state.get(k)! : keyAlter(p.step, keyNow);
    const tiedFrom = kids(el, 'tie').some((t) => t.getAttribute('type') === 'stop');
    kid(el, 'accidental')?.remove();
    // a note tied over the barline carries its accidental from the previous bar; never repeat it
    const tiedOver = tiedFrom && !state.has(k);
    if (!tiedOver && inEffect !== p.alter) {
      const acc = el.ownerDocument.createElement('accidental');
      acc.textContent = ACC[p.alter] ?? 'natural';
      el.insertBefore(acc, kids(el).find((c) => AFTER_ACCIDENTAL.includes(c.tagName)) ?? null);
    }
    state.set(k, p.alter);
  }
}

function refreshMeasure(part: Element, measure: Element) {
  recomputeAccidentals(measure, contextAt(part, measure).fifths);
}

// --- pitch ops --------------------------------------------------------------------------------

export function setPitch(doc: Document, id: string, p: Pitch): EditResult {
  const l = locate(doc, id);
  writePitch(l.note, p);
  refreshMeasure(l.part, l.measure);
  return { touched: [l.measureIndex], select: id };
}

/** ↑/↓: move by a semitone, respelling sensibly in the key. */
export function stepSemitone(doc: Document, id: string, delta: 1 | -1): EditResult {
  const l = locate(doc, id);
  const p = readPitch(l.note);
  if (!p) throw new EditError('no-note');
  const fifths = contextAt(l.part, l.measure).fifths;
  // raising a flat / lowering a sharp keeps the letter (B♭→B, F♯→F)
  let next: Pitch;
  if ((delta > 0 && p.alter < 0) || (delta < 0 && p.alter > 0)) next = { ...p, alter: p.alter + delta };
  else next = spellMidi(pitchToMidi(p) + delta, fifths, delta > 0 ? 'sharp' : 'flat');
  return setPitch(doc, id, next);
}

/** Letter key on a selected note (or rest): that letter in the key, nearest octave. */
export function setLetter(doc: Document, id: string, step: Pitch['step']): EditResult {
  const l = locate(doc, id);
  const fifths = contextAt(l.part, l.measure).fifths;
  const ref = readPitch(l.note) ?? previousPitch(l);
  const p = nearestOctave(step, keyAlter(step, fifths), ref ? pitchToMidi(ref) : defaultMidi(l.part));
  if (kid(l.note, 'rest')) kid(l.note, 'rest')!.remove();
  return setPitch(doc, id, p);
}

function defaultMidi(part: Element): number {
  const clef = part.getElementsByTagName('clef')[0];
  const sign = clef ? kid(clef, 'sign')?.textContent : 'G';
  return sign === 'F' ? 50 : 67;
}

function previousPitch(l: Located): Pitch | null {
  const notes = Array.from(l.part.getElementsByTagName('note'));
  const voice = kid(l.note, 'voice')?.textContent ?? '1';
  for (let i = notes.indexOf(l.note) - 1; i >= 0; i--) {
    if ((kid(notes[i], 'voice')?.textContent ?? '1') !== voice) continue;
    const p = readPitch(notes[i]);
    if (p) return p;
  }
  return null;
}

// --- duration / rest ops ---------------------------------------------------------------------------

function eventOf(c: MeasureContent, note: Element): MEvent {
  const e = c.events.find((ev) => ev.els.includes(note));
  if (!e) throw new EditError('no-note');
  return e;
}

/**
 * Overwrite [onset, onset+dur) of one voice with `insert` (MuseScore-style). Events fully inside are
 * removed, a partly covered event before is shortened, and what is left of a partly covered event
 * after becomes rests.
 */
function overwrite(doc: Document, c: MeasureContent, ctx: PartContext, voice: { voice: string; staff: string }, onset: number, dur: number, insert: MEvent | null) {
  const end = onset + dur;
  const mine = (e: MEvent) => e.voice === voice.voice && e.staff === voice.staff;
  const kept: MEvent[] = [];
  const added: MEvent[] = [];
  for (const e of c.events) {
    if (!mine(e) || e === insert) {
      kept.push(e);
      continue;
    }
    const eEnd = e.onset + e.dur;
    if (eEnd <= onset || e.onset >= end) {
      kept.push(e);
      continue;
    }
    if (isTuplet(e)) throw new EditError('tuplet');
    // its notes end early or disappear: a tie into or out of them would dangle
    for (const n of e.els) detachTies(n, e.onset < onset ? 'start' : 'both');
    if (e.onset < onset) {
      // shorten the event that starts before the region
      for (const n of e.els) if (!setNoteDuration(n, onset - e.onset, ctx.divisions)) throw new EditError('not-representable');
      e.dur = onset - e.onset;
      kept.push(e);
    }
    if (eEnd > end) added.push(...restEvents(doc, end, eEnd, ctx.divisions, voice.voice, voice.staff));
  }
  c.events = [...kept, ...added];
  if (insert && !c.events.includes(insert)) c.events.push(insert);
}

export function setDuration(doc: Document, id: string, dur: number): EditResult {
  const l = locate(doc, id);
  const ctx = contextAt(l.part, l.measure);
  const c = readMeasure(l.measure);
  const ev = eventOf(c, l.note);
  if (isTuplet(ev)) throw new EditError('tuplet');
  if (!typeFor(dur, ctx.divisions)) throw new EditError('not-representable');
  if (ev.onset + dur > measureLength(ctx)) throw new EditError('past-barline');
  const old = ev.dur;
  for (const n of ev.els) setNoteDuration(n, dur, ctx.divisions);
  ev.dur = dur;
  if (dur > old) overwrite(doc, c, ctx, ev, ev.onset + old, dur - old, ev);
  else if (dur < old) {
    // rests now separate the note from the one it was tied to
    for (const n of ev.els) detachTies(n, 'start');
    c.events.push(...restEvents(doc, ev.onset + dur, ev.onset + old, ctx.divisions, ev.voice, ev.staff));
  }
  writeMeasure(l.measure, c);
  refreshMeasure(l.part, l.measure);
  return { touched: [l.measureIndex], select: id };
}

/** "." : toggle one dot on the selected note's duration. */
export function toggleDot(doc: Document, id: string): EditResult {
  const l = locate(doc, id);
  const ctx = contextAt(l.part, l.measure);
  const d = Number(kid(l.note, 'duration')?.textContent ?? 0);
  const t = typeFor(d, ctx.divisions);
  if (!t) throw new EditError('not-representable');
  const next = t.dots > 0 ? d / (2 - 1 / 2 ** t.dots) : d * 1.5;
  ensureDivisions(l.part, next);
  const ctx2 = contextAt(l.part, l.measure);
  return setDuration(doc, id, Math.round((next * ctx2.divisions) / ctx.divisions));
}

/** Delete: a chord member is removed; a single note becomes a rest of the same length. */
export function deleteNote(doc: Document, id: string): EditResult {
  const l = locate(doc, id);
  const c = readMeasure(l.measure);
  const ev = eventOf(c, l.note);
  if (ev.els.length > 1) {
    const rest = ev.els.filter((n) => n !== l.note);
    // the voice advances by the chord's shortest note; removing it would shift everything after
    const shortest = Math.min(...rest.map((n) => Number(kid(n, 'duration')?.textContent ?? 0)));
    if (shortest > ev.dur) throw new EditError('split-chord');
    detachTies(l.note);
    ev.els = rest; // writeMeasure re-marks the <chord/> members
    l.note.remove();
    writeMeasure(l.measure, c);
    refreshMeasure(l.part, l.measure);
    return { touched: [l.measureIndex], select: ev.els[0].getAttribute('id') ?? undefined };
  }
  if (kid(l.note, 'rest')) return { touched: [], select: id };
  const n = l.note;
  detachTies(n);
  for (const name of ['pitch', 'unpitched', 'tie', 'accidental', 'stem', 'beam', 'notations', 'lyric', 'notehead']) kids(n, name).forEach((x) => x.remove());
  const rest = doc.createElement('rest');
  n.insertBefore(rest, kid(n, 'duration') ?? n.firstChild);
  refreshMeasure(l.part, l.measure);
  return { touched: [l.measureIndex], select: id };
}

/** Make sure the part's divisions can express `ticksInOldDivisions` exactly; rescales the part if not. */
function ensureDivisions(part: Element, value: number) {
  if (Number.isInteger(value)) return;
  // double divisions until the value is whole
  let factor = 1;
  while (!Number.isInteger(value * factor) && factor < 64) factor *= 2;
  rescalePart(part, factor);
}

export function rescalePart(part: Element, factor: number) {
  if (factor === 1) return;
  for (const d of Array.from(part.getElementsByTagName('divisions'))) d.textContent = String(Number(d.textContent) * factor);
  for (const d of Array.from(part.getElementsByTagName('duration'))) d.textContent = String(Number(d.textContent) * factor);
  for (const o of Array.from(part.getElementsByTagName('offset'))) o.textContent = String(Number(o.textContent) * factor);
}

/** Duration in the part's divisions for a quarter-note fraction (e.g. 0.5 = eighth), rescaling if needed. */
export function divisionsFor(doc: Document, partIndex: number, measureIndex: number, quarters: number): number {
  const part = partsOf(doc)[partIndex];
  const measure = kids(part, 'measure')[measureIndex];
  let ctx = contextAt(part, measure);
  const v = quarters * ctx.divisions;
  if (!Number.isInteger(v)) {
    ensureDivisions(part, v);
    ctx = contextAt(part, measure);
  }
  return Math.round(quarters * ctx.divisions);
}

// --- input mode ---------------------------------------------------------------------------------

export function cursorAtNote(doc: Document, id: string): Cursor {
  const l = locate(doc, id);
  const c = readMeasure(l.measure);
  const ev = eventOf(c, l.note);
  return { part: l.partIndex, measure: l.measureIndex, staff: ev.staff, voice: ev.voice, onset: ev.onset };
}

/** The event under a cursor (for drawing it and for the next write). */
export function eventAtCursor(doc: Document, cur: Cursor): MEvent | undefined {
  const part = partsOf(doc)[cur.part];
  const m = part && kids(part, 'measure')[cur.measure];
  if (!m) return undefined;
  return readMeasure(m).events.find((e) => e.voice === cur.voice && e.staff === cur.staff && e.onset <= cur.onset && cur.onset < e.onset + e.dur);
}

/**
 * Write a note (pitch) or rest (null) of `dur` at the cursor, overwriting whatever was there.
 * Returns the new note id; the caller advances the cursor with `advance`.
 */
export function writeAtCursor(doc: Document, cur: Cursor, pitchOrStep: Pitch | Pitch['step'] | null, dur: number): EditResult {
  const part = partsOf(doc)[cur.part];
  const measure = kids(part, 'measure')[cur.measure];
  if (!measure) throw new EditError('no-measure');
  const ctx = contextAt(part, measure);
  if (cur.onset + dur > measureLength(ctx)) throw new EditError('past-barline');
  if (!typeFor(dur, ctx.divisions)) throw new EditError('not-representable');
  const c = readMeasure(measure);
  const newId = nextNoteId(part, cur.part)();
  const note = makeRest(doc, dur, ctx.divisions, cur.voice, cur.staff);
  note.setAttribute('id', newId);
  if (pitchOrStep !== null) {
    let p: Pitch;
    if (typeof pitchOrStep === 'string') {
      const ref = previousPitchAt(c, cur) ?? previousPitchBefore(part, measure, cur.voice) ?? defaultMidi(part);
      p = nearestOctave(pitchOrStep, keyAlter(pitchOrStep, ctx.fifths), ref);
    } else p = pitchOrStep;
    writePitch(note, p);
  }
  const ev: MEvent = { onset: cur.onset, dur, els: [note], pre: [], voice: cur.voice, staff: cur.staff };
  overwrite(doc, c, ctx, cur, cur.onset, dur, ev);
  writeMeasure(measure, c);
  refreshMeasure(part, measure);
  return { touched: [cur.measure], select: newId };
}

/** Last pitch of `voice` in measures before `measure`, as MIDI. */
function previousPitchBefore(part: Element, measure: Element, voice: string): number | null {
  const ms = kids(part, 'measure');
  for (let i = ms.indexOf(measure) - 1; i >= 0; i--) {
    const notes = kids(ms[i], 'note').filter((n) => (kid(n, 'voice')?.textContent ?? '1') === voice);
    for (let j = notes.length - 1; j >= 0; j--) {
      const p = readPitch(notes[j]);
      if (p) return pitchToMidi(p);
    }
  }
  return null;
}

function previousPitchAt(c: MeasureContent, cur: Cursor): number | null {
  const evs = c.events
    .filter((e) => e.voice === cur.voice && e.staff === cur.staff && e.onset < cur.onset && !isRestEvent(e))
    .sort((a, b) => b.onset - a.onset);
  const p = evs[0] && readPitch(evs[0].els[0]);
  return p ? pitchToMidi(p) : null;
}

/** Move the cursor past `dur`; wraps to the next measure at the barline. */
export function advance(doc: Document, cur: Cursor, dur: number): Cursor {
  const part = partsOf(doc)[cur.part];
  const measures = kids(part, 'measure');
  const len = measureLength(contextAt(part, measures[cur.measure]));
  const onset = cur.onset + dur;
  if (onset < len) return { ...cur, onset };
  if (cur.measure + 1 < measures.length) return { ...cur, measure: cur.measure + 1, onset: 0 };
  return { ...cur, onset: len };
}

/** ←/→ in input mode: jump to the previous/next event of the cursor's voice. */
export function moveCursor(doc: Document, cur: Cursor, dir: 1 | -1): Cursor {
  const part = partsOf(doc)[cur.part];
  const measures = kids(part, 'measure');
  const starts = (mi: number) =>
    readMeasure(measures[mi])
      .events.filter((e) => e.voice === cur.voice && e.staff === cur.staff)
      .map((e) => e.onset)
      .sort((a, b) => a - b);
  const here = starts(cur.measure);
  if (dir > 0) {
    const n = here.find((o) => o > cur.onset);
    if (n !== undefined) return { ...cur, onset: n };
    return cur.measure + 1 < measures.length ? { ...cur, measure: cur.measure + 1, onset: 0 } : cur;
  }
  const p = [...here].reverse().find((o) => o < cur.onset);
  if (p !== undefined) return { ...cur, onset: p };
  if (cur.measure === 0) return { ...cur, onset: 0 };
  const prev = starts(cur.measure - 1);
  return { ...cur, measure: cur.measure - 1, onset: prev[prev.length - 1] ?? 0 };
}

/** Shift+letter: add a chord note above the highest note of the selected chord. */
export function addChordNote(doc: Document, id: string, step: Pitch['step']): EditResult {
  const l = locate(doc, id);
  const ctx = contextAt(l.part, l.measure);
  const c = readMeasure(l.measure);
  const ev = eventOf(c, l.note);
  if (isRestEvent(ev)) return setLetter(doc, id, step);
  const top = Math.max(...ev.els.map((n) => (readPitch(n) ? pitchToMidi(readPitch(n)!) : 0)));
  let p = nearestOctave(step, keyAlter(step, ctx.fifths), top);
  if (pitchToMidi(p) <= top) p = { ...p, octave: p.octave + 1 };
  const base = ev.els[0];
  const n = base.cloneNode(true) as Element;
  for (const name of ['lyric', 'tie', 'notations', 'beam', 'accidental']) kids(n, name).forEach((x) => x.remove());
  const newId = nextNoteId(l.part, l.partIndex)();
  n.setAttribute('id', newId);
  writePitch(n, p);
  ev.els.push(n);
  writeMeasure(l.measure, c);
  refreshMeasure(l.part, l.measure);
  return { touched: [l.measureIndex], select: newId };
}

/** The note a tie from `note` would end on: same pitch in the very next event of its voice/staff (or null). */
function tieTarget(part: Element, note: Element, p: Pitch): Element | null {
  const voice = kid(note, 'voice')?.textContent ?? '1';
  const staff = kid(note, 'staff')?.textContent ?? '1';
  const all = Array.from(part.getElementsByTagName('note'));
  const sameLine = (n: Element) => (kid(n, 'voice')?.textContent ?? '1') === voice && (kid(n, 'staff')?.textContent ?? '1') === staff;
  let k = all.indexOf(note) + 1;
  // skip the rest of this chord and grace notes, then take the next event (a rest ends the search)
  while (k < all.length && (!sameLine(all[k]) || kid(all[k], 'chord') || kid(all[k], 'grace'))) k++;
  for (let j = k; j < all.length && (j === k || kid(all[j], 'chord')); j++) {
    const q = readPitch(all[j]);
    if (q && pitchToMidi(q) === pitchToMidi(p)) return all[j];
  }
  return null;
}

/** The note whose tie ends on `note`: same pitch in the previous event of its voice/staff (or null). */
function tieSource(part: Element, note: Element, p: Pitch): Element | null {
  const voice = kid(note, 'voice')?.textContent ?? '1';
  const staff = kid(note, 'staff')?.textContent ?? '1';
  const all = Array.from(part.getElementsByTagName('note'));
  const sameLine = (n: Element) => (kid(n, 'voice')?.textContent ?? '1') === voice && (kid(n, 'staff')?.textContent ?? '1') === staff;
  // skip back over this note's own chord head, then collect the previous event (members follow their head)
  let k = all.indexOf(note);
  while (k > 0 && kid(all[k], 'chord')) k--;
  for (k--; k >= 0; k--) {
    const n = all[k];
    if (!sameLine(n) || kid(n, 'grace')) continue;
    const q = readPitch(n);
    if (q && pitchToMidi(q) === pitchToMidi(p) && kids(n, 'tie').some((t) => t.getAttribute('type') === 'start')) return n;
    if (!kid(n, 'chord')) return null; // reached the head of the previous event
  }
  return null;
}

/** Before a note is removed or shortened, drop the matching half of any tie it is part of. */
function detachTies(note: Element, which: 'start' | 'both' = 'both') {
  const p = readPitch(note);
  const part = note.parentElement?.parentElement;
  if (!p || !part) return;
  const ties = kids(note, 'tie').map((t) => t.getAttribute('type'));
  if (ties.includes('start')) {
    const next = tieTarget(part, note, p);
    if (next) removeTie(next, 'stop');
    removeTie(note, 'start');
  }
  if (which === 'both' && ties.includes('stop')) {
    const prev = tieSource(part, note, p);
    if (prev) removeTie(prev, 'start');
    removeTie(note, 'stop');
  }
}

/** Toggle a tie from this note to the same pitch in the next event of its voice. */
export function toggleTie(doc: Document, id: string): EditResult {
  const l = locate(doc, id);
  const p = readPitch(l.note);
  if (!p) throw new EditError('no-note');
  const next = tieTarget(l.part, l.note, p);
  const has = kids(l.note, 'tie').some((t) => t.getAttribute('type') === 'start');
  const touched = [l.measureIndex];
  if (has) {
    removeTie(l.note, 'start');
    if (next) removeTie(next, 'stop');
  } else {
    if (!next) throw new EditError('no-note');
    addTie(l.note, 'start');
    addTie(next, 'stop');
    touched.push(kids(l.part, 'measure').indexOf(next.parentElement!));
  }
  return { touched, select: id };
}

function addTie(n: Element, type: 'start' | 'stop') {
  const doc = n.ownerDocument;
  const tie = doc.createElement('tie');
  tie.setAttribute('type', type);
  const dur = kid(n, 'duration')!;
  n.insertBefore(tie, dur.nextSibling);
  let notations = kid(n, 'notations');
  if (!notations) {
    notations = doc.createElement('notations');
    n.insertBefore(notations, kid(n, 'lyric') ?? kid(n, 'play') ?? null);
  }
  const tied = doc.createElement('tied');
  tied.setAttribute('type', type);
  notations.appendChild(tied);
}

function removeTie(n: Element, type: 'start' | 'stop') {
  kids(n, 'tie')
    .filter((t) => t.getAttribute('type') === type)
    .forEach((t) => t.remove());
  for (const nt of kids(n, 'notations')) {
    kids(nt, 'tied')
      .filter((t) => t.getAttribute('type') === type)
      .forEach((t) => t.remove());
    if (!nt.children.length) nt.remove();
  }
}

// --- measures ------------------------------------------------------------------------------------

/** Append an empty measure (whole-measure rests) to every part. */
export function appendMeasure(doc: Document): EditResult {
  let index = 0;
  for (const part of partsOf(doc)) {
    const ms = kids(part, 'measure');
    const last = ms[ms.length - 1];
    const ctx = contextAt(part, last);
    const m = doc.createElement('measure');
    m.setAttribute('number', String(Number(last.getAttribute('number')) + 1 || ms.length + 1));
    // move a final barline (e.g. light-heavy) to the new last measure
    const finalBar = kids(last, 'barline').find((b) => b.getAttribute('location') !== 'left' && kid(b, 'bar-style')?.textContent === 'light-heavy');
    const len = measureLength(ctx);
    for (let s = 1; s <= ctx.staves; s++) {
      if (s > 1) {
        const b = doc.createElement('backup');
        const d = doc.createElement('duration');
        d.textContent = String(len);
        b.appendChild(d);
        m.appendChild(b);
      }
      const voice = s === 1 ? '1' : String(4 * (s - 1) + 1);
      const r = makeRest(doc, len, ctx.divisions, voice, String(s));
      kid(r, 'rest')!.setAttribute('measure', 'yes');
      m.appendChild(r);
    }
    if (finalBar) m.appendChild(finalBar);
    part.appendChild(m);
    index = ms.length;
  }
  return { touched: [index] };
}

/** Remove the last measure of every part (refused when only one is left). */
export function removeLastMeasure(doc: Document): EditResult {
  const parts = partsOf(doc);
  if (kids(parts[0], 'measure').length <= 1) throw new EditError('last-measure');
  let index = 0;
  for (const part of parts) {
    const ms = kids(part, 'measure');
    const last = ms[ms.length - 1];
    const finalBar = kids(last, 'barline').find((b) => b.getAttribute('location') !== 'left');
    last.remove();
    if (finalBar) ms[ms.length - 2].appendChild(finalBar);
    index = ms.length - 2;
  }
  return { touched: [index] };
}

export const parseDoc = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
export const serialize = (doc: Document) => new XMLSerializer().serializeToString(doc);
