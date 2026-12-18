// Shared geometry for the practice staves (own simple SVG): spelling with sharps, staff steps, ledger lines.
import { octaveOf } from '../../sing/notes';

// letter index (C=0 … B=6) and sharp for each pitch class
const SPELL: [number, boolean][] = [[0, false], [0, true], [1, false], [1, true], [2, false], [3, false], [3, true], [4, false], [4, true], [5, false], [5, true], [6, false]];
/** bottom staff line as a diatonic step (C0 = 0): E4 on treble, G2 on bass */
export const BOTTOM_LINE = { treble: 4 * 7 + 2, bass: 2 * 7 + 4 };
/** px per staff step */
export const HALF = 5;

/** diatonic step (C0 = 0) and sharp of a written pitch */
export function spell(midi: number): { step: number; sharp: boolean } {
  const [letter, sharp] = SPELL[((midi % 12) + 12) % 12];
  return { step: octaveOf(midi) * 7 + letter, sharp };
}

/** steps of the ledger lines a note at `step` needs on a staff whose bottom line is `bottom` */
export function ledgerSteps(step: number, bottom: number): number[] {
  const out: number[] = [];
  for (let s = bottom - 2; s >= step; s -= 2) out.push(s);
  for (let s = bottom + 10; s <= step; s += 2) out.push(s);
  return out;
}
