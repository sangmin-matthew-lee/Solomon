// The last Vocal Range result, kept on this device only (localStorage). Nothing is uploaded.
import { comfortableRange, type Mark } from './comfort';
import { falsettoHigh, rangeFromSteps, type StepRecord } from './range';
import type { PartLabel } from './ranges';

const KEY = 'solomon.practice.range';

/** The result as one plain object (for display now, voice type / key suggestions later). */
export interface RangeResult {
  version: 1;
  measuredAt: string;
  part: PartLabel;
  /** chest-voice range; null when no note passed */
  low: number | null;
  high: number | null;
  semitones: number;
  gaps: number[];
  falsettoHigh: number | null;
  comfortable: { low: number; high: number } | null;
  marks: Record<number, Mark>;
  steps: StepRecord[];
}

export function buildResult(steps: StepRecord[], marks: Record<number, Mark>, part: PartLabel, measuredAt = new Date().toISOString()): RangeResult {
  const r = rangeFromSteps(steps);
  return {
    version: 1,
    measuredAt,
    part,
    low: r?.low ?? null,
    high: r?.high ?? null,
    semitones: r?.semitones ?? 0,
    gaps: r?.gaps ?? [],
    falsettoHigh: falsettoHigh(steps, r?.high ?? null),
    comfortable: comfortableRange(steps, marks),
    marks,
    steps,
  };
}

export function loadRange(): RangeResult | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && v.version === 1 && Array.isArray(v.steps) ? (v as RangeResult) : null;
  } catch {
    return null;
  }
}

export function saveRange(r: RangeResult) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    // private mode / quota: the result still shows, it just isn't kept
  }
}

export function clearRange() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
