// One Sing Along run (a continuous pass): collects pitch frames, judges notes once the
// playhead has passed them, and keeps the total, combo and counts. Pure, no DOM.
import { COMBO_KEEPS, JUDGMENTS, scoreNote, totalScore, type Frame, type Judgment, type NoteScore } from './scoring';
import type { SingTarget } from './targets';

export interface TickFrame {
  /** song tick the frame was sung at (latency offset already applied) */
  tick: number;
  midi: number;
  clarity: number;
  rms: number;
}

export interface RunNote extends SingTarget {
  /** null until the note is over */
  result: NoteScore | null;
}

export interface RunSnapshot {
  /** 0-100, null before anything was scored */
  score: number | null;
  combo: number;
  maxCombo: number;
  counts: Record<Judgment, number>;
  /** the latest judged note, for the pop-up */
  last: RunNote | null;
  judged: number;
}

export class SingRun {
  readonly notes: RunNote[];
  private frames: TickFrame[] = [];
  private next = 0;
  private judgments: Judgment[] = [];
  private combo = 0;
  private maxCombo = 0;
  private last: RunNote | null = null;

  private readonly strictOctave: boolean;

  /** Targets that start in [fromTick, toTick) belong to this run. */
  constructor(targets: SingTarget[], fromTick: number, toTick: number, strictOctave: boolean) {
    this.strictOctave = strictOctave;
    this.notes = targets.filter((t) => t.start >= fromTick && t.start < toTick).map((t) => ({ ...t, result: null }));
  }

  addFrame(f: TickFrame) {
    this.frames.push(f);
  }

  /**
   * Judge every note that ends at or before `tick`. `ticksPerSecond` converts the note and its
   * frames to ms (the grace period and minimum length are in ms).
   */
  advance(tick: number, ticksPerSecond: number) {
    const ms = (t: number) => (t / ticksPerSecond) * 1000;
    while (this.next < this.notes.length && this.notes[this.next].start + this.notes[this.next].duration <= tick) {
      const n = this.notes[this.next++];
      const end = n.start + n.duration;
      const frames: Frame[] = this.frames.filter((f) => f.tick >= n.start && f.tick < end).map((f) => ({ ms: ms(f.tick), midi: f.midi, clarity: f.clarity, rms: f.rms }));
      n.result = scoreNote(n.midis, frames, { startMs: ms(n.start), durationMs: ms(n.duration), strictOctave: this.strictOctave });
      const j = n.result.judgment;
      if (j === null) continue; // too short to judge: no score, combo unchanged
      this.judgments.push(j);
      this.combo = COMBO_KEEPS.has(j) ? this.combo + 1 : 0;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.last = n;
    }
    // frames before the next open note are no longer needed
    const keepFrom = this.notes[this.next]?.start ?? Infinity;
    if (this.frames.length > 64 && this.frames[0].tick < keepFrom) this.frames = this.frames.filter((f) => f.tick >= keepFrom);
  }

  /** Judge everything left (end of song or loop pass). */
  finish(ticksPerSecond: number) {
    this.advance(Infinity, ticksPerSecond);
  }

  /** Number of judged notes so far and the latest one (cheap, for per-frame effects). */
  get judgedCount() {
    return this.judgments.length;
  }
  get lastJudged(): RunNote | null {
    return this.last;
  }

  get done() {
    return this.next >= this.notes.length;
  }

  snapshot(): RunSnapshot {
    const counts = Object.fromEntries(JUDGMENTS.map((j) => [j, 0])) as Record<Judgment, number>;
    for (const j of this.judgments) counts[j]++;
    return { score: totalScore(this.judgments), combo: this.combo, maxCombo: this.maxCombo, counts, last: this.last, judged: this.judgments.length };
  }
}
