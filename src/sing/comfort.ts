// Comfortable range (estimate): the longest run of neighbouring chest notes that were passed
// and felt easy. The default "easy/hard" mark per note comes from how the note was held.
import type { StepMetrics, StepRecord } from './range';

/** a steady hold: standard deviation of cents at most this */
export const COMFY_STD_CENTS = 20;
/** found the note quickly: from the step start to the passing hold */
export const COMFY_LOCK_MS = 1500;
/** even loudness: rms std / mean at most this */
export const COMFY_RMS_CV = 0.35;
/** shorter runs are not reported as a range */
export const MIN_COMFY_NOTES = 3;

export type Mark = 'easy' | 'hard';

export function defaultMark(m: StepMetrics | null): Mark {
  if (!m) return 'hard';
  return m.stdCents <= COMFY_STD_CENTS && m.lockMs <= COMFY_LOCK_MS && m.rmsCv <= COMFY_RMS_CV ? 'easy' : 'hard';
}

/** Default marks for every passed chest note. */
export function defaultMarks(steps: StepRecord[]): Record<number, Mark> {
  const marks: Record<number, Mark> = {};
  for (const s of steps) if (s.voice === 'chest' && s.outcome === 'pass') marks[s.midi] = defaultMark(s.metrics);
  return marks;
}

/**
 * Longest contiguous run (in semitones) of passed chest notes marked easy. A note that was missed,
 * skipped, marked hard or never sung breaks the run; ties go to the steadier run (lower mean std).
 */
export function comfortableRange(steps: StepRecord[], marks: Record<number, Mark>): { low: number; high: number } | null {
  const std = new Map<number, number>();
  for (const s of steps) if (s.voice === 'chest' && s.outcome === 'pass' && s.metrics) std.set(s.midi, s.metrics.stdCents);
  const easy = [...std.keys()].filter((m) => (marks[m] ?? 'hard') === 'easy').sort((a, b) => a - b);
  let best: { low: number; high: number; std: number } | null = null;
  let i = 0;
  while (i < easy.length) {
    let j = i;
    while (j + 1 < easy.length && easy[j + 1] === easy[j] + 1) j++;
    const run = easy.slice(i, j + 1);
    const s = run.reduce((a, m) => a + std.get(m)!, 0) / run.length;
    const len = run.length;
    const bestLen: number = best ? best.high - best.low + 1 : 0;
    if (len >= MIN_COMFY_NOTES && (len > bestLen || (len === bestLen && s < best!.std))) best = { low: run[0], high: run[len - 1], std: s };
    i = j + 1;
  }
  return best && { low: best.low, high: best.high };
}
