// Vocal Range (음역 측정): the measurement as a pure state machine plus the result data object.
// The target starts low and rises a semitone per step; a step passes after holding the exact note
// (strict octave) for RANGE_HOLD_MS. If the very first note passes, it first goes down until a miss.
import { HoldTracker, RANGE_HOLD_MS, type HoldState } from './hold';
import type { PartLabel } from './ranges';

/** Default first note per part preset (MIDI): S G3, A E3, T B2, B E2. */
export const START_NOTES: Record<PartLabel, number> = { S: 55, A: 52, T: 47, B: 40 };
/** A step without a pass after this long counts as a miss. */
export const STEP_TIMEOUT_MS = 8000;
/** Misses in a row (after the first success) that end the measurement. */
export const TOP_MISSES = 3;
/** Safety bounds: C1 … C7. */
export const MIN_MIDI = 24;
export const MAX_MIDI = 96;

export type Voice = 'chest' | 'falsetto';
export type Outcome = 'pass' | 'miss' | 'skip';

export interface StepMetrics {
  /** from the step start (after the reference) to the start of the passing hold */
  lockMs: number;
  /** standard deviation of cents during the hold */
  stdCents: number;
  /** loudness consistency during the hold: std / mean of the rms */
  rmsCv: number;
  /** mean signed cents during the hold */
  meanCents: number;
}

export interface StepRecord {
  midi: number;
  outcome: Outcome;
  voice: Voice;
  /** only for passed steps */
  metrics: StepMetrics | null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export interface MeterState extends HoldState {
  timedOut: boolean;
  metrics: StepMetrics | null;
}

/** Collects one step's frames: hold-to-pass, timeout and the hold's metrics. */
export class StepMeter {
  private hold = new HoldTracker(RANGE_HOLD_MS);
  private startMs = 0;
  private ok: { ms: number; cents: number; rms: number }[] = [];
  private result: StepMetrics | null = null;

  /** `startMs`: when the singer can start (after the reference note) */
  begin(startMs: number) {
    this.hold.reset();
    this.startMs = startMs;
    this.ok = [];
    this.result = null;
  }

  /** `cents` from the exact target (no octave folding), null when silent/unvoiced */
  push(ms: number, cents: number | null, rms: number): MeterState {
    if (ms < this.startMs) return { progress: 0, passed: false, avgCents: null, timedOut: false, metrics: null };
    if (this.result) return { progress: 1, passed: true, avgCents: this.result.meanCents, timedOut: false, metrics: this.result };
    if (cents !== null) this.ok.push({ ms, cents, rms });
    const h = this.hold.push(ms, cents);
    if (h.passed) {
      const held = this.ok.filter((f) => f.ms >= ms - RANGE_HOLD_MS && Math.abs(f.cents) <= 50);
      const c = held.map((f) => f.cents);
      const r = held.map((f) => f.rms);
      const rm = mean(r);
      this.result = {
        lockMs: Math.max(0, ms - RANGE_HOLD_MS - this.startMs),
        stdCents: std(c),
        rmsCv: rm > 0 ? std(r) / rm : 0,
        meanCents: mean(c),
      };
      return { ...h, timedOut: false, metrics: this.result };
    }
    return { ...h, timedOut: ms - this.startMs >= STEP_TIMEOUT_MS, metrics: null };
  }
}

export type Phase = 'first' | 'down' | 'up' | 'done';

/**
 * One pass (chest or falsetto). Chest: first note → down while passing → up from start + 1.
 * Falsetto: straight up from its start; every miss counts (there is no low end to find).
 */
export class RangeSession {
  readonly steps: StepRecord[] = [];
  readonly voice: Voice;
  private readonly start: number;
  phase: Phase;
  target: number;
  private anyPass = false;
  private misses = 0;

  constructor(start: number, voice: Voice = 'chest') {
    this.start = Math.min(MAX_MIDI, Math.max(MIN_MIDI, start));
    this.target = this.start;
    this.voice = voice;
    this.phase = voice === 'chest' ? 'first' : 'up';
  }

  get done() {
    return this.phase === 'done';
  }

  pass(metrics: StepMetrics) {
    if (this.done) return;
    this.steps.push({ midi: this.target, outcome: 'pass', voice: this.voice, metrics });
    this.anyPass = true;
    this.misses = 0;
    if (this.phase === 'first' || this.phase === 'down') {
      this.phase = 'down';
      if (this.target - 1 < MIN_MIDI) this.goUp();
      else this.target--;
    } else this.rise();
  }

  /** a timeout ('miss') or the skip button ('skip') */
  miss(outcome: 'miss' | 'skip' = 'miss') {
    if (this.done) return;
    this.steps.push({ midi: this.target, outcome, voice: this.voice, metrics: null });
    if (this.phase === 'down') return this.goUp();
    if (this.phase === 'first') {
      this.phase = 'up';
      return this.rise();
    }
    if (this.anyPass || this.voice === 'falsetto') this.misses++;
    if (this.misses >= TOP_MISSES) this.phase = 'done';
    else this.rise();
  }

  /** "더 이상 못 올라가요" */
  stop() {
    this.phase = 'done';
  }

  private goUp() {
    this.phase = 'up';
    this.target = this.start;
    this.rise();
  }

  private rise() {
    if (this.target + 1 > MAX_MIDI) this.phase = 'done';
    else this.target++;
  }
}

export interface RangeSpan {
  low: number;
  high: number;
  semitones: number;
  octaves: number;
  /** notes between low and high that were not passed */
  gaps: number[];
}

/** Lowest/highest passed chest note, with gaps. Null when nothing passed. */
export function rangeFromSteps(steps: StepRecord[]): RangeSpan | null {
  const passed = new Set(steps.filter((s) => s.voice === 'chest' && s.outcome === 'pass').map((s) => s.midi));
  if (!passed.size) return null;
  const low = Math.min(...passed);
  const high = Math.max(...passed);
  const gaps: number[] = [];
  for (let m = low + 1; m < high; m++) if (!passed.has(m)) gaps.push(m);
  return { low, high, semitones: high - low, octaves: (high - low) / 12, gaps };
}

/** Highest falsetto note above the chest range, or null. */
export function falsettoHigh(steps: StepRecord[], chestHigh: number | null): number | null {
  const f = steps.filter((s) => s.voice === 'falsetto' && s.outcome === 'pass').map((s) => s.midi);
  if (!f.length) return null;
  const h = Math.max(...f);
  return chestHigh === null || h > chestHigh ? h : null;
}
