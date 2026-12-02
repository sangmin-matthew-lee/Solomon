import type { Pitch } from './types';

export const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const STEP_SEMIS: Record<Pitch['step'], number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Position of each natural step on the line of fifths, relative to C. */
const STEP_FIFTHS: Record<Pitch['step'], number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };

export function pitchToMidi(p: Pitch): number {
  return (p.octave + 1) * 12 + STEP_SEMIS[p.step] + p.alter;
}

/** Line-of-fifths position of a spelled pitch class (C=0, G=1, F=-1, F#=6, Bb=-2...). */
export function pitchFifths(step: Pitch['step'], alter: number): number {
  return STEP_FIFTHS[step] + 7 * alter;
}

export function fifthsToSpelling(fifths: number): { step: Pitch['step']; alter: number } {
  // natural steps occupy -1..5; shift by multiples of 7 adds sharps/flats
  const alter = Math.floor((fifths + 1) / 7);
  const natural = fifths - 7 * alter;
  const step = (Object.keys(STEP_FIFTHS) as Pitch['step'][]).find((s) => STEP_FIFTHS[s] === natural)!;
  return { step, alter };
}

/**
 * An interval on the line of fifths plus a semitone count fixing the octave.
 * e.g. down a major second: fifths = -2, semitones = -2.
 */
export interface Interval {
  fifths: number;
  semitones: number;
}

/** Semitone size (mod 12) of a line-of-fifths step count. */
export function fifthsToSemitoneClass(fifths: number): number {
  return (((fifths * 7) % 12) + 12) % 12;
}

/** Build the interval from key `fromFifths` to key `toFifths` going in `direction` (never more than an octave). */
export function intervalBetweenKeys(fromFifths: number, toFifths: number, direction: 'up' | 'down'): Interval {
  const fifths = toFifths - fromFifths;
  const cls = fifthsToSemitoneClass(fifths);
  let semitones: number;
  if (direction === 'up') semitones = cls;
  else semitones = cls === 0 ? 0 : cls - 12;
  // a unison spelled as an augmented/diminished unison going "down" (e.g. A -> Ab)
  if (cls === 0 && fifths !== 0) semitones = 0;
  return { fifths, semitones };
}

/** The direction with the smaller semitone distance; ties (tritone) go down. */
export function nearestDirection(fromFifths: number, toFifths: number): 'up' | 'down' {
  const cls = fifthsToSemitoneClass(toFifths - fromFifths);
  return cls <= 5 ? 'up' : 'down';
}

export function transposePitch(p: Pitch, iv: Interval): Pitch {
  const f = pitchFifths(p.step, p.alter) + iv.fifths;
  const { step, alter } = fifthsToSpelling(f);
  const targetMidi = pitchToMidi(p) + iv.semitones;
  // choose the octave so that the spelled pitch matches the target midi number
  const base = STEP_SEMIS[step] + alter;
  const octave = Math.round((targetMidi - base) / 12) - 1;
  return { step, alter, octave };
}

/** Major-key tonic names by fifths, for UI. */
export function keyName(fifths: number, mode: 'major' | 'minor' = 'major'): string {
  const f = mode === 'major' ? fifths : fifths + 3;
  const { step, alter } = fifthsToSpelling(f);
  const acc = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
  return `${step}${acc}${mode === 'minor' ? 'm' : ''}`;
}

/** Pick the enharmonic equivalent (±12 fifths) with the fewest accidentals; ties use `prefer`. */
export function simplestKey(fifths: number, prefer: 'sharp' | 'flat'): number {
  const options = [fifths - 12, fifths, fifths + 12];
  options.sort((a, b) => Math.abs(a) - Math.abs(b) || (prefer === 'sharp' ? b - a : a - b));
  return options[0];
}
