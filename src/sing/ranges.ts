// Voice-range presets for pitch practice (common church-choir ranges, MIDI numbers).
export type PartLabel = 'S' | 'A' | 'T' | 'B';

export interface VoiceRange {
  low: number;
  high: number;
  /** default single note and scale start */
  start: number;
  /** tenor reads treble clef an octave lower */
  clef: 'treble' | 'treble8vb' | 'bass';
}

export const RANGES: Record<PartLabel, VoiceRange> = {
  S: { low: 60, high: 81, start: 72, clef: 'treble' }, // C4–A5, start C5
  A: { low: 55, high: 76, start: 67, clef: 'treble' }, // G3–E5, start G4
  T: { low: 48, high: 69, start: 60, clef: 'treble8vb' }, // C3–A4, start C4
  B: { low: 40, high: 64, start: 55, clef: 'bass' }, // E2–E4, start G3
};

/** Highest scale step above the start (솔 = a fifth). */
export const SCALE_SPAN = 7;

/** Next round's start a semitone up, or null when 솔 would leave the range. */
export function nextRoundStart(start: number, range: VoiceRange): number | null {
  return start + 1 + SCALE_SPAN <= range.high ? start + 1 : null;
}
