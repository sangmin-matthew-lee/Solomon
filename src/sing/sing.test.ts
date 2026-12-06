import { describe, expect, it } from 'vitest';
import { detectPitch, FRAME_SIZE, HOP_SIZE, hzToMidi, midiToHz } from './pitch';
import { centsOff, judge, scoreNote, totalScore, type Frame } from './scoring';
import { estimateLatency } from './calibrate';

const SR = 48000;

/** Sine (optionally with vibrato) analysed like the worklet does: FRAME_SIZE windows every HOP_SIZE. */
function sungFrames(hz: number, ms: number, opts: { startMs?: number; amp?: number; vibratoCents?: number; vibratoHz?: number } = {}): Frame[] {
  const { startMs = 0, amp = 0.3, vibratoCents = 0, vibratoHz = 5.5 } = opts;
  const n = Math.round((ms / 1000) * SR);
  const buf = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const f = hz * 2 ** ((vibratoCents * Math.sin((2 * Math.PI * vibratoHz * i) / SR)) / 1200);
    phase += (2 * Math.PI * f) / SR;
    buf[i] = amp * Math.sin(phase);
  }
  const frames: Frame[] = [];
  for (let at = 0; at + FRAME_SIZE <= n; at += HOP_SIZE) {
    const r = detectPitch(buf.subarray(at, at + FRAME_SIZE), SR);
    frames.push({ ms: startMs + ((at + FRAME_SIZE / 2) / SR) * 1000, midi: r.freq ? hzToMidi(r.freq) : 0, clarity: r.clarity, rms: r.rms });
  }
  return frames;
}

describe('pitch detection', () => {
  for (const hz of [80, 110, 165, 220, 330, 440, 660, 880, 1000]) {
    it(`finds ${hz} Hz within 5 cents`, () => {
      const frames = sungFrames(hz, 300);
      for (const f of frames) {
        expect(f.clarity).toBeGreaterThan(0.9);
        expect(Math.abs((f.midi - hzToMidi(hz)) * 100)).toBeLessThan(5);
      }
    });
  }
  it('reports silence as unvoiced', () => {
    const r = detectPitch(new Float32Array(FRAME_SIZE), SR);
    expect(r.rms).toBe(0);
  });
  it('reports white noise with low clarity or no pitch', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const noise = Float32Array.from({ length: FRAME_SIZE }, () => 0.3 * rnd());
    const r = detectPitch(noise, SR);
    expect(r.freq === 0 || r.clarity < 0.8).toBe(true);
  });
});

describe('scoreNote', () => {
  const A4 = 69;
  const note = { startMs: 0, durationMs: 600, strictOctave: false };
  const at = (cents: number) => sungFrames(midiToHz(A4 + cents / 100), 600);

  it.each([
    [0, 'PERFECT'],
    [30, 'GREAT'],
    [80, 'GOOD'],
    [150, 'NORMAL'],
    [-150, 'NORMAL'],
    [300, 'BAD'],
  ])('%i cents off → %s', (cents, expected) => {
    const r = scoreNote([A4], at(cents), note);
    expect(r.judgment).toBe(expected);
    expect(Math.abs(r.cents! - cents)).toBeLessThan(5);
  });

  it('silence is a miss, judged BAD', () => {
    const silent: Frame[] = Array.from({ length: 25 }, (_, i) => ({ ms: i * 21, midi: 0, clarity: 0, rms: 0 }));
    expect(scoreNote([A4], silent, note)).toEqual({ judgment: 'BAD', cents: null, missed: true });
    expect(scoreNote([A4], [], note).missed).toBe(true);
  });

  it('a quiet or unclear voice is ignored like silence', () => {
    expect(scoreNote([A4], sungFrames(440, 600, { amp: 0.005 }), note).missed).toBe(true);
  });

  it('an octave lower is on pitch unless octaves are strict', () => {
    const low = sungFrames(220, 600);
    expect(scoreNote([A4], low, note).judgment).toBe('PERFECT');
    expect(scoreNote([A4], low, { ...note, strictOctave: true }).judgment).toBe('BAD');
  });

  it('centred vibrato is not punished (median)', () => {
    expect(scoreNote([A4], sungFrames(440, 800, { vibratoCents: 40 }), { ...note, durationMs: 800 }).judgment).toBe('PERFECT');
  });

  it('ignores a scoop inside the onset grace', () => {
    const scoop = sungFrames(midiToHz(A4 - 3), 100).concat(sungFrames(440, 500, { startMs: 100 }));
    expect(scoreNote([A4], scoop, note).judgment).toBe('PERFECT');
  });

  it('skips notes too short to judge, shrinking the grace on short ones', () => {
    // 100 ms: grace 30 ms leaves 70 ms < 80 → not scored
    expect(scoreNote([A4], at(0), { ...note, durationMs: 100 }).judgment).toBeNull();
    // 150 ms: grace 45 ms leaves 105 ms → scored
    expect(scoreNote([A4], at(0), { ...note, durationMs: 150 }).judgment).toBe('PERFECT');
  });

  it('divisi: the closer chord note counts', () => {
    const r = scoreNote([A4 + 4, A4], at(10), note);
    expect(r.judgment).toBe('PERFECT');
  });

  it('folds cents into -600..600', () => {
    expect(centsOff(57, 69, false)).toBeCloseTo(0);
    expect(centsOff(76, 69, false)).toBeCloseTo(-500);
    expect(centsOff(57.3, 69, false)).toBeCloseTo(30);
    expect(centsOff(57, 69, true)).toBeCloseTo(-1200);
  });

  it('thresholds are inclusive', () => {
    expect([25, 25.1, 50, 100, 200, 200.1].map(judge)).toEqual(['PERFECT', 'GREAT', 'GREAT', 'GOOD', 'NORMAL', 'BAD']);
  });

  it('total is the average of note points', () => {
    expect(totalScore([])).toBeNull();
    expect(totalScore(['PERFECT', 'GOOD', 'BAD'])).toBe(57);
  });
});

describe('latency calibration', () => {
  it('takes the median delay from beep to first voiced frame', () => {
    const beeps = [1000, 1800, 2600, 3400];
    const delays = [180, 220, 200, 400];
    const frames = beeps.flatMap((b, i) => sungFrames(440, 200, { startMs: b + delays[i] }));
    const got = estimateLatency(beeps, frames)!;
    expect(got).toBeGreaterThan(205);
    expect(got).toBeLessThan(245);
  });
  it('gives up when most beeps got no answer', () => {
    expect(estimateLatency([1000, 1800, 2600, 3400], sungFrames(440, 200, { startMs: 1200 }))).toBeNull();
  });
});

describe('buildTargets', async () => {
  const { parseMusicXml } = await import('../import/parseMusicXml');
  const { defaultSettings, resolveScore } = await import('../model/voices');
  const { playOrder } = await import('../playback/form');
  const { buildTimeline } = await import('../playback/timeline');
  const { buildTargets } = await import('./targets');
  const note = (step: string, oct: number, dur: number, extra = '') =>
    `<note>${extra.includes('<chord/>') ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>${dur}</duration><voice>1</voice>${extra.replace('<chord/>', '')}</note>`;
  const lyr = (v: number, t: string) => `<lyric number="${v}"><syllabic>single</syllabic><text>${t}</text></lyric>`;
  const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<barline location="left"><repeat direction="forward"/></barline>
${note('C', 5, 2, `<tie type="start"/><type>half</type><notations><tied type="start"/></notations>${lyr(1, 'a')}${lyr(2, 'x')}`)}
${note('C', 5, 2, '<tie type="stop"/><type>half</type><notations><tied type="stop"/></notations>')}
</measure>
<measure number="2">
${note('E', 5, 4, `<type>whole</type>${lyr(1, 'b')}${lyr(2, 'y')}`)}
${note('G', 5, 4, '<chord/><type>whole</type>')}
<barline location="right"><repeat direction="backward"/></barline>
</measure>
<measure number="3"><note><rest/><duration>4</duration><voice>1</voice></note></measure>
</part></score-partwise>`;
  const { score } = parseMusicXml(xml);
  const rs = resolveScore(score, defaultSettings(score));
  const order = playOrder(score.measures);
  const voice = rs.voices[0].id;
  const q = score.ticksPerQuarter;

  it('one target per tie chain and chord, syllable of the repeat pass, rests skipped', () => {
    const ts = buildTargets(buildTimeline(rs, order), rs, voice, 0);
    expect(order).toEqual([0, 1, 0, 1, 2]);
    expect(ts.map((t) => [t.start / q, t.duration / q, t.midis, t.lyric])).toEqual([
      [0, 4, [72], 'a'],
      [4, 4, [76, 79], 'b'],
      [8, 4, [72], 'x'],
      [12, 4, [76, 79], 'y'],
    ]);
  });
  it('follows divisi and the member key', () => {
    const ts = buildTargets(buildTimeline(rs, order, { [voice]: 'lower' }), rs, voice, -2);
    expect(ts[1].midis).toEqual([74]);
    expect(ts[0].midis).toEqual([70]);
  });
});

describe('SingRun', async () => {
  const { SingRun } = await import('./run');
  const tps = 1000; // 1 tick = 1 ms
  const target = (start: number, duration: number, midi = 69) => ({ start, duration, midis: [midi], lyric: '', pos: 0 });
  const sing = (run: InstanceType<typeof SingRun>, from: number, to: number, midi: number) => {
    for (let t = from; t < to; t += 20) run.addFrame({ tick: t, midi, clarity: 0.95, rms: 0.2 });
  };

  it('judges notes once the playhead passes them; combo, max combo and total', () => {
    const run = new SingRun([target(0, 500), target(500, 500), target(1000, 500), target(1500, 500)], 0, Infinity, false);
    sing(run, 0, 500, 69); // PERFECT
    sing(run, 500, 1000, 69.4); // GREAT (40 cents)
    // 1000-1500 silent → BAD, breaks combo
    sing(run, 1500, 2000, 69.8); // GOOD (80 cents)
    run.advance(999, tps);
    expect(run.snapshot()).toMatchObject({ combo: 1, judged: 1, score: 100 });
    run.finish(tps);
    const s = run.snapshot();
    expect(s.counts).toEqual({ PERFECT: 1, GREAT: 1, GOOD: 1, NORMAL: 0, BAD: 1 });
    expect(s.maxCombo).toBe(2);
    expect(s.combo).toBe(1);
    expect(s.score).toBe(Math.round((100 + 90 + 0 + 70) / 4));
    expect(run.done).toBe(true);
  });

  it('too-short notes are left out of score and combo', () => {
    const run = new SingRun([target(0, 500), target(500, 60), target(560, 500)], 0, Infinity, false);
    sing(run, 0, 1100, 69);
    run.finish(tps);
    expect(run.snapshot()).toMatchObject({ judged: 2, combo: 2, score: 100 });
    expect(run.notes[1].result?.judgment).toBeNull();
  });

  it('only covers targets starting inside its range (a new run after seek or loop wrap)', () => {
    const run = new SingRun([target(0, 500), target(500, 500), target(1000, 500)], 500, 1000, false);
    expect(run.notes.map((n) => n.start)).toEqual([500]);
  });
});
