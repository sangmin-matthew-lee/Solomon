// Input-mode cursor kept in quarter notes, so it survives a part's divisions being rescaled.
import { contextAt, kids, measureLength } from './measure';
import { eventAtCursor, moveCursor, partsOf, type Cursor } from './ops';

export interface QCursor {
  part: number;
  measure: number;
  staff: string;
  voice: string;
  q: number; // quarter notes from the start of the measure
}

function divisions(doc: Document, part: number, measure: number) {
  const p = partsOf(doc)[part];
  return contextAt(p, kids(p, 'measure')[measure]).divisions;
}

export function toCursor(doc: Document, c: QCursor): Cursor {
  return { part: c.part, measure: c.measure, staff: c.staff, voice: c.voice, onset: Math.round(c.q * divisions(doc, c.part, c.measure)) };
}

export function toQ(doc: Document, c: Cursor): QCursor {
  return { part: c.part, measure: c.measure, staff: c.staff, voice: c.voice, q: c.onset / divisions(doc, c.part, c.measure) };
}

/** Advance by `quarters`; at the barline go to the next measure (or stay at the end of the last). */
export function advanceQ(doc: Document, c: QCursor, quarters: number): QCursor {
  const p = partsOf(doc)[c.part];
  const ms = kids(p, 'measure');
  const ctx = contextAt(p, ms[c.measure]);
  const lenQ = measureLength(ctx) / ctx.divisions;
  const q = c.q + quarters;
  if (q < lenQ - 1e-9) return { ...c, q };
  if (c.measure + 1 < ms.length) return { ...c, measure: c.measure + 1, q: 0 };
  return { ...c, q: lenQ };
}

export function moveQ(doc: Document, c: QCursor, dir: 1 | -1): QCursor {
  return toQ(doc, moveCursor(doc, toCursor(doc, c), dir));
}

/** Id of the note/rest under the cursor (to highlight it). */
export function cursorNoteId(doc: Document, c: QCursor): string | null {
  return eventAtCursor(doc, toCursor(doc, c))?.els[0]?.getAttribute('id') ?? null;
}
