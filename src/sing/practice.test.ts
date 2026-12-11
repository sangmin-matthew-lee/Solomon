import { describe, expect, it } from 'vitest';
import { HoldTracker } from './hold';
import { analyzeHz, compareToTarget, noteName } from './notes';
import { midiToHz } from './pitch';
import { nextRoundStart, RANGES } from './ranges';
import { buildScaleRound, judgeRound, mostOffDegree, type BeatFrame } from './scale';
import { sungFrames } from './testTones';

// Pitch detection itself (80–1000 Hz within 5 cents, silence, noise) is covered in sing.test.ts.

describe('note names, octaves and cents', () => {
  it('A4 = 440 Hz, middle C = C4, lowest A = A0', () => {
    expect(analyzeHz(440)).toMatchObject({ name: 'A4', octave: 4, midi: 69 });
    expect(analyzeHz(440).cents).toBeCloseTo(0, 6);
    expect(analyzeHz(261.63).name).toBe('C4');
    expect(analyzeHz(27.5).name).toBe('A0');
    expect(noteName(61)).toBe('C#4');
  });
  it('octave changes between B and C', () => {
    expect(analyzeHz(midiToHz(59)).name).toBe('B3');
    expect(analyzeHz(midiToHz(60)).name).toBe('C4');
    expect(analyzeHz(midiToHz(59.6))).toMatchObject({ name: 'C4' });
    expect(analyzeHz(midiToHz(59.6)).cents).toBeCloseTo(-40, 6);
  });
  it('rounds to the nearest semitone around the half-way point', () => {
    const just = analyzeHz(midiToHz(69 + 0.499));
    expect(just.name).toBe('A4');
    expect(just.cents).toBeCloseTo(49.9, 6);
    const over = analyzeHz(midiToHz(69 + 0.501));
    expect(over.name).toBe('A#4');
    expect(over.cents).toBeCloseTo(-49.9, 6);
    expect(analyzeHz(midiToHz(69 - 0.499)).name).toBe('A4');
  });
});

describe('compareToTarget', () => {
  const C4 = 60;
  it.each([
    [0, 'excellent', true],
    [30, 'good', true],
    [-30, 'good', true],
    [80, 'okay', false],
    [150, 'off', false],
  ])('%i cents → %s', (cents, level, ok) => {
    // through real detection of a synthetic tone
    const f = sungFrames(midiToHz(C4 + cents / 100), 200)[1];
    const c = compareToTarget(f.midi, C4, false);
    expect(c.level).toBe(level);
    expect(c.ok).toBe(ok);
    expect(Math.abs(c.cents - cents)).toBeLessThan(5);
  });
  it('the right note an octave lower is reported as such, and fails only when octaves are strict', () => {
    const low = sungFrames(midiToHz(C4 - 12), 200)[1].midi; // detected C3
    const c = compareToTarget(low, C4, false);
    expect(c).toMatchObject({ octaveDiff: -1, level: 'excellent', ok: true });
    expect(compareToTarget(low, C4, true)).toMatchObject({ octaveDiff: -1, level: 'off', ok: false });
    expect(compareToTarget(C4 + 24.2, C4, false).octaveDiff).toBe(2);
  });
});

describe('HoldTracker', () => {
  const feed = (h: HoldTracker, from: number, to: number, cents: number | null) => {
    let s = h.push(from, cents);
    for (let t = from + 20; t < to; t += 20) s = h.push(t, cents);
    return s;
  };
  it('passes after a second within tolerance and reports the average', () => {
    const h = new HoldTracker();
    expect(feed(h, 0, 600, 10).progress).toBeGreaterThan(0.5);
    const s = feed(h, 600, 1100, -10);
    expect(s.passed).toBe(true);
    expect(s.avgCents!).toBeGreaterThan(-10);
    expect(s.avgCents!).toBeLessThan(10);
  });
  it('forgives a short dip but restarts after a long one', () => {
    const a = new HoldTracker();
    feed(a, 0, 500, 0);
    feed(a, 500, 600, null); // 100 ms dip
    expect(feed(a, 600, 1100, 0).passed).toBe(true);
    const b = new HoldTracker();
    feed(b, 0, 500, 0);
    feed(b, 500, 800, 200); // 300 ms off pitch
    expect(feed(b, 800, 1300, 0).passed).toBe(false);
    expect(feed(b, 1300, 1900, 0).passed).toBe(true);
  });
  it('silence never passes', () => {
    expect(feed(new HoldTracker(), 0, 3000, null)).toEqual({ progress: 0, passed: false, avgCents: null });
  });
});

describe('5-note scale', () => {
  it('builds 1-2-3-4-5-4-3-2-1 in major degrees, last note held two beats', () => {
    const r = buildScaleRound(62); // D4
    expect(r.map((n) => n.solfege).join('')).toBe('도레미파솔파미레도');
    expect(r.map((n) => n.midi)).toEqual([62, 64, 66, 67, 69, 67, 66, 64, 62]);
    expect(r.map((n) => n.startBeat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r[8].beats).toBe(2);
  });

  const BPM = 90;
  const msPerBeat = 60000 / BPM;
  /** sing a round with each degree's offset in cents (undefined = silent) */
  const sing = (start: number, offsets: Record<number, number | undefined>): BeatFrame[] =>
    buildScaleRound(start).flatMap((n) => {
      const off = offsets[n.degree] ?? 0;
      if (offsets[n.degree] === undefined && n.degree in offsets) return [];
      return sungFrames(midiToHz(n.midi + off / 100), n.beats * msPerBeat, { startMs: n.startBeat * msPerBeat }).map((f) => ({ beat: f.ms / msPerBeat, midi: f.midi, clarity: f.clarity, rms: f.rms }));
    });

  it('judges each note and finds the degree that was consistently flat', () => {
    const res = judgeRound(buildScaleRound(60), sing(60, { 3: -40 }), BPM, false);
    expect(res.filter((r) => r.note.degree === 3).every((r) => r.level === 'good' && r.cents! < -30)).toBe(true);
    expect(res.filter((r) => r.note.degree !== 3).every((r) => r.level === 'excellent')).toBe(true);
    expect(mostOffDegree(res)).toMatchObject({ degree: 3, solfege: '미', direction: 'flat' });
  });

  it('a silent note is unjudged; a clean round has no most-off degree', () => {
    const res = judgeRound(buildScaleRound(60), sing(60, { 5: undefined }), BPM, false);
    expect(res[4]).toMatchObject({ cents: null, level: null });
    expect(mostOffDegree(judgeRound(buildScaleRound(60), sing(60, {}), BPM, false))).toBeNull();
  });

  it('sung an octave lower: on pitch with octave reported, off when strict', () => {
    const low = sing(48, {});
    expect(judgeRound(buildScaleRound(60), low, BPM, false).every((r) => r.level === 'excellent' && r.octaveDiff === -1)).toBe(true);
    expect(judgeRound(buildScaleRound(60), low, BPM, true).every((r) => r.level === 'off')).toBe(true);
  });

  it('rises a semitone per round until 솔 would leave the range', () => {
    const s = RANGES.S; // C4–A5, start C5: C5 → C#5 → D5 (솔 = A5), then stop
    expect(nextRoundStart(72, s)).toBe(73);
    expect(nextRoundStart(73, s)).toBe(74);
    expect(nextRoundStart(74, s)).toBeNull();
  });
});
