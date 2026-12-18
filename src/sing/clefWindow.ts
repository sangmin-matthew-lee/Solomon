// Which part of a range is readable on each clef for beginners: at most 2 ledger lines beyond the staff.
export type Clef = 'treble' | 'bass';

/** Readable window per clef (MIDI). Treble A3–C6, bass C2–E4. */
export const CLEF_WINDOWS: Record<Clef, { low: number; high: number }> = {
  treble: { low: 57, high: 84 },
  bass: { low: 36, high: 64 },
};

export interface ClefSpan {
  low: number;
  high: number;
  /** part of the range below / above the window is not shown */
  cutLow: boolean;
  cutHigh: boolean;
}

/** The range clamped to a clef's window, or null when nothing of it is readable there (hide that staff). */
export function clampToClef(low: number, high: number, clef: Clef): ClefSpan | null {
  const w = CLEF_WINDOWS[clef];
  const lo = Math.max(low, w.low);
  const hi = Math.min(high, w.high);
  if (lo > hi) return null;
  return { low: lo, high: hi, cutLow: low < w.low, cutHigh: high > w.high };
}
