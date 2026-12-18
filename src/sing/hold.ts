// Hold-to-pass for single-note practice: the note counts once the voice stays in tolerance
// for HOLD_MS; short dips (a breath of vibrato, a detection glitch) are forgiven.

export const HOLD_MS = 1000;
export const HOLD_GAP_MS = 150;
export const HOLD_CENTS = 50;
/** Vocal Range steps pass faster: many notes in a row */
export const RANGE_HOLD_MS = 700;

export interface HoldState {
  /** 0..1 of the hold so far */
  progress: number;
  passed: boolean;
  /** average signed cents over the passing hold */
  avgCents: number | null;
}

export class HoldTracker {
  private start: number | null = null;
  private lastOk: number | null = null;
  private cents: number[] = [];
  private passed = false;
  private avg: number | null = null;
  private readonly holdMs: number;

  constructor(holdMs = HOLD_MS) {
    this.holdMs = holdMs;
  }

  /** `cents` = distance from the target for a voiced frame in the right octave, null when silent or wrong */
  push(timeMs: number, cents: number | null): HoldState {
    if (this.passed) return this.state(timeMs);
    const ok = cents !== null && Math.abs(cents) <= HOLD_CENTS;
    const gap = this.lastOk !== null && timeMs - this.lastOk > HOLD_GAP_MS;
    if (ok) {
      if (this.start === null || gap) {
        this.start = timeMs;
        this.cents = [];
      }
      this.lastOk = timeMs;
      this.cents.push(cents);
      if (timeMs - this.start >= this.holdMs) {
        this.passed = true;
        this.avg = this.cents.reduce((a, b) => a + b, 0) / this.cents.length;
      }
    } else if (gap) {
      this.start = null;
      this.lastOk = null;
      this.cents = [];
    }
    return this.state(timeMs);
  }

  reset() {
    this.start = null;
    this.lastOk = null;
    this.cents = [];
    this.passed = false;
    this.avg = null;
  }

  private state(timeMs: number): HoldState {
    if (this.passed) return { progress: 1, passed: true, avgCents: this.avg };
    if (this.start === null || this.lastOk === null || timeMs - this.lastOk > HOLD_GAP_MS) return { progress: 0, passed: false, avgCents: null };
    return { progress: Math.min(1, (this.lastOk - this.start) / this.holdMs), passed: false, avgCents: null };
  }
}
