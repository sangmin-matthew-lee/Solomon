import { describe, expect, it } from 'vitest';
import { comfortableRange, defaultMark, defaultMarks, MIN_COMFY_NOTES } from './comfort';
import { clampToClef } from './clefWindow';
import { HoldTracker, RANGE_HOLD_MS } from './hold';
import { noteName, octaveOf } from './notes';
import { octaveLayers, octavesIn } from './octaveStack';
import { falsettoHigh, rangeFromSteps, RangeSession, START_NOTES, STEP_TIMEOUT_MS, StepMeter, TOP_MISSES, type StepMetrics, type StepRecord } from './range';
import { buildResult } from './rangeStore';
import { isVoiced, type Frame } from './scoring';
import { sungFrames } from './testTones';

const A2 = 45;
const C3 = 48;
const C4 = 60;
const E4 = 64;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const steady: StepMetrics = { lockMs: 300, stdCents: 8, rmsCv: 0.1, meanCents: 2 };
const shaky: StepMetrics = { lockMs: 300, stdCents: 35, rmsCv: 0.1, meanCents: 2 };
const pass = (midi: number, metrics = steady): StepRecord => ({ midi, outcome: 'pass', voice: 'chest', metrics });
const miss = (midi: number): StepRecord => ({ midi, outcome: 'miss', voice: 'chest', metrics: null });

describe('note math', () => {
  it('names, octaves and semitone spans', () => {
    expect(noteName(A2)).toBe('A2');
    expect(noteName(E4)).toBe('E4');
    expect(octaveOf(C4)).toBe(4);
    expect(octaveOf(C4 - 1)).toBe(3); // B3
    const r = rangeFromSteps([pass(A2), pass(E4)])!;
    expect(r.semitones).toBe(19);
    expect(r.octaves).toBeCloseTo(1.58, 2);
    expect(Object.values(START_NOTES).map(noteName)).toEqual(['G3', 'E3', 'B2', 'E2']);
  });
});

describe('rangeFromSteps', () => {
  it('lowest/highest passed chest note with gaps; misses, skips and falsetto ignored', () => {
    const steps: StepRecord[] = [
      miss(43),
      { midi: 44, outcome: 'skip', voice: 'chest', metrics: null },
      pass(45),
      pass(46),
      miss(47),
      pass(48),
      miss(49),
      miss(50),
      { midi: 52, outcome: 'pass', voice: 'falsetto', metrics: steady },
    ];
    expect(rangeFromSteps(steps)).toEqual({ low: 45, high: 48, semitones: 3, octaves: 0.25, gaps: [47] });
    expect(falsettoHigh(steps, 48)).toBe(52);
    expect(falsettoHigh(steps, 53)).toBeNull();
    expect(rangeFromSteps([miss(40)])).toBeNull();
  });
});

describe('clampToClef', () => {
  it('A2–E4: bass shows all, treble only A3–E4 (lower part cut)', () => {
    expect(clampToClef(A2, E4, 'bass')).toEqual({ low: A2, high: E4, cutLow: false, cutHigh: false });
    expect(clampToClef(A2, E4, 'treble')).toEqual({ low: 57, high: E4, cutLow: true, cutHigh: false });
  });
  it('C4–C5: treble all, bass up to E4', () => {
    expect(clampToClef(C4, 72, 'treble')).toEqual({ low: C4, high: 72, cutLow: false, cutHigh: false });
    expect(clampToClef(C4, 72, 'bass')).toEqual({ low: C4, high: E4, cutLow: false, cutHigh: true });
  });
  it('E2–G2: bass only', () => {
    expect(clampToClef(40, 43, 'bass')).toEqual({ low: 40, high: 43, cutLow: false, cutHigh: false });
    expect(clampToClef(40, 43, 'treble')).toBeNull();
  });
  it('C5–C6: treble only', () => {
    expect(clampToClef(72, 84, 'treble')).toEqual({ low: 72, high: 84, cutLow: false, cutHigh: false });
    expect(clampToClef(72, 84, 'bass')).toBeNull();
  });
});

describe('octaveLayers', () => {
  it('stacks the octaves sung per key', () => {
    const layers = octaveLayers([24, 36, 48, 50, 37]); // C1 C2 C3 D3 C#2
    expect(layers[0]).toEqual([1, 2, 3]);
    expect(layers[1]).toEqual([2]);
    expect(layers[2]).toEqual([3]);
    expect(layers[11]).toEqual([]);
    expect(octavesIn(layers)).toEqual([1, 2, 3]);
  });
});

describe('comfortable range', () => {
  it('default marks from the hold', () => {
    expect(defaultMark(steady)).toBe('easy');
    expect(defaultMark(shaky)).toBe('hard');
    expect(defaultMark({ ...steady, lockMs: 3000 })).toBe('hard');
    expect(defaultMark({ ...steady, rmsCv: 0.6 })).toBe('hard');
    expect(defaultMark(null)).toBe('hard');
  });
  it('longest easy run; a miss or a hard mark breaks it; the user can mark notes hard', () => {
    const steps = [pass(45), pass(46), pass(47), miss(48), pass(49), pass(50), pass(51), pass(52), pass(53, shaky), pass(54)];
    const marks = defaultMarks(steps);
    expect(comfortableRange(steps, marks)).toEqual({ low: 49, high: 52 });
    expect(comfortableRange(steps, { ...marks, 50: 'hard' })).toEqual({ low: 45, high: 47 });
    expect(comfortableRange(steps, { ...marks, 50: 'hard', 46: 'hard' })).toBeNull();
    expect(MIN_COMFY_NOTES).toBe(3);
  });
  it('ties go to the steadier run', () => {
    const wobbly = { ...steady, stdCents: 15 };
    const steps = [pass(45, wobbly), pass(46, wobbly), pass(47, wobbly), miss(48), pass(49), pass(50), pass(51)];
    expect(comfortableRange(steps, defaultMarks(steps))).toEqual({ low: 49, high: 51 });
  });
});

describe('HoldTracker with the range hold time', () => {
  it('passes after 0.7 s', () => {
    const h = new HoldTracker(RANGE_HOLD_MS);
    let passed = false;
    for (let t = 0; t <= 650; t += 10) passed = h.push(t, 5).passed;
    expect(passed).toBe(false);
    for (let t = 660; t <= 720; t += 10) passed = h.push(t, 5).passed;
    expect(passed).toBe(true);
  });
});

describe('RangeSession', () => {
  it('goes down first when the first note passes, then up from start + 1, and stops after 3 misses at the top', () => {
    const s = new RangeSession(47);
    s.pass(steady); // B2
    expect([s.phase, s.target]).toEqual(['down', 46]);
    s.pass(steady);
    s.miss(); // 45 too low
    expect([s.phase, s.target]).toEqual(['up', 48]);
    s.pass(steady);
    for (let i = 0; i < TOP_MISSES - 1; i++) s.miss();
    expect(s.done).toBe(false);
    s.pass(steady); // a pass resets the count
    for (let i = 0; i < TOP_MISSES; i++) s.miss();
    expect(s.done).toBe(true);
  });
  it('misses before the first success (start too low) do not end it', () => {
    const s = new RangeSession(40);
    for (let i = 0; i < 5; i++) s.miss('skip');
    expect([s.done, s.phase, s.target]).toEqual([false, 'up', 45]);
    s.pass(steady);
    expect(s.phase).toBe('up'); // passes after misses keep rising
    expect(s.target).toBe(46);
  });
  it('falsetto counts every miss', () => {
    const s = new RangeSession(70, 'falsetto');
    for (let i = 0; i < TOP_MISSES; i++) s.miss();
    expect(s.done).toBe(true);
  });
  it('stop() ends it', () => {
    const s = new RangeSession(50);
    s.stop();
    expect(s.done).toBe(true);
  });
});

// A simulated singer, sung through StepMeter frame by frame (sine tones analysed like the mic worklet).
describe('simulated measurement', () => {
  const silent = (startMs: number, ms: number): Frame[] => {
    const out: Frame[] = [];
    for (let t = 0; t < ms; t += 10) out.push({ ms: startMs + t, midi: 0, clarity: 0, rms: 0 });
    return out;
  };

  it('A2–E4 singer with two missing and two unstable notes', () => {
    const can = (m: number) => m >= A2 && m <= E4 && m !== 50 && m !== 58;
    const unstable = new Set([61, 62]);
    const session = new RangeSession(START_NOTES.T); // B2
    const meter = new StepMeter();
    let clock = 0;
    let guard = 0;
    while (!session.done && guard++ < 60) {
      const target = session.target;
      meter.begin(clock);
      const frames = can(target) ? sungFrames(hz(target), 1200, { startMs: clock + 200, vibratoCents: unstable.has(target) ? 40 : 0 }) : silent(clock, STEP_TIMEOUT_MS + 100);
      let done = false;
      for (const f of frames) {
        const cents = isVoiced(f) ? (f.midi - target) * 100 : null;
        const st = meter.push(f.ms, cents, f.rms);
        if (st.passed && st.metrics) {
          session.pass(st.metrics);
          done = true;
          break;
        }
        if (st.timedOut) {
          session.miss();
          done = true;
          break;
        }
      }
      if (!done) session.miss();
      clock = frames[frames.length - 1].ms + 50;
    }
    expect(session.done).toBe(true);
    const r = rangeFromSteps(session.steps)!;
    expect([noteName(r.low), noteName(r.high)]).toEqual(['A2', 'E4']);
    expect(r.gaps).toEqual([50, 58]);
    // went down from B2 to A2, missed G#2, then rose; three misses after E4 ended it
    expect(session.steps.slice(0, 4).map((s) => [s.midi, s.outcome])).toEqual([
      [47, 'pass'],
      [46, 'pass'],
      [45, 'pass'],
      [44, 'miss'],
    ]);
    expect(session.steps.slice(-3).map((s) => s.outcome)).toEqual(['miss', 'miss', 'miss']);
    const marks = defaultMarks(session.steps);
    expect(marks[61]).toBe('hard');
    expect(marks[62]).toBe('hard');
    expect(marks[C3]).toBe('easy');
    const res = buildResult(session.steps, marks, 'T', '2026-01-01T00:00:00Z');
    expect(res.comfortable).toEqual({ low: 51, high: 57 }); // D#3–A3, the longest steady run
    expect(res).toMatchObject({ low: A2, high: E4, semitones: 19, falsettoHigh: null });
  });
});
