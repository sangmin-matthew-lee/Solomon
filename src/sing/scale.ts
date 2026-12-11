// 5-note scale warm-up: 1-2-3-4-5-4-3-2-1 (major degrees), judged per note.
import { compareToTarget } from './notes';
import { SCALE_SPAN } from './ranges';
import { GRACE_FRACTION, GRACE_MS, isVoiced, MIN_SCORED_MS, practiceLevel, type PracticeLevel } from './scoring';

export const SCALE_DEGREES = [1, 2, 3, 4, 5, 4, 3, 2, 1] as const;
export const SOLFEGE: Record<number, string> = { 1: '도', 2: '레', 3: '미', 4: '파', 5: '솔' };
const SEMITONES: Record<number, number> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: SCALE_SPAN };
/** beats per round: 8 notes × 1 + final 2 + 1 beat rest */
export const ROUND_BEATS = 11;
/** a degree is reported as "most off" only from this many cents on */
export const MOST_OFF_MIN_CENTS = 20;

export interface ScaleNote {
  index: number;
  degree: number;
  solfege: string;
  midi: number;
  startBeat: number;
  beats: number;
}

export function buildScaleRound(startMidi: number): ScaleNote[] {
  let beat = 0;
  return SCALE_DEGREES.map((degree, index) => {
    const beats = index === SCALE_DEGREES.length - 1 ? 2 : 1;
    const n = { index, degree, solfege: SOLFEGE[degree], midi: startMidi + SEMITONES[degree], startBeat: beat, beats };
    beat += beats;
    return n;
  });
}

export interface BeatFrame {
  /** beats from the start of the sung round (latency already removed) */
  beat: number;
  midi: number;
  clarity: number;
  rms: number;
}

export interface ScaleNoteResult {
  note: ScaleNote;
  /** median signed cents from the note name, null when nothing was sung */
  cents: number | null;
  level: PracticeLevel | null;
  /** most common octave offset of the sung frames */
  octaveDiff: number;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function judgeRound(round: ScaleNote[], frames: BeatFrame[], bpm: number, strictOctave: boolean): ScaleNoteResult[] {
  const msPerBeat = 60000 / bpm;
  return round.map((note) => {
    const dur = note.beats * msPerBeat;
    const grace = Math.min(GRACE_MS, dur * GRACE_FRACTION) / msPerBeat;
    const from = note.startBeat + grace;
    const to = note.startBeat + note.beats;
    const voiced = frames.filter((f) => f.beat >= from && f.beat < to && isVoiced({ ms: 0, midi: f.midi, clarity: f.clarity, rms: f.rms }));
    if (dur - grace * msPerBeat < MIN_SCORED_MS || !voiced.length) return { note, cents: null, level: null, octaveDiff: 0 };
    const cmp = voiced.map((f) => compareToTarget(f.midi, note.midi, strictOctave));
    const cents = median(cmp.map((c) => c.cents));
    const octaveDiff = median(cmp.map((c) => c.octaveDiff));
    return { note, cents, level: practiceLevel(Math.abs(cents)), octaveDiff: Math.round(octaveDiff) };
  });
}

export interface MostOff {
  degree: number;
  solfege: string;
  /** mean signed cents over all sung notes of that degree */
  cents: number;
  /** flat / sharp when at least 2/3 of its notes lean the same way, else unsteady */
  direction: 'flat' | 'sharp' | 'unsteady';
}

/** The scale degree that was furthest off on average (one round or a whole session). */
export function mostOffDegree(results: ScaleNoteResult[]): MostOff | null {
  const by = new Map<number, number[]>();
  for (const r of results) if (r.cents !== null) by.set(r.note.degree, [...(by.get(r.note.degree) ?? []), r.cents]);
  let best: MostOff | null = null;
  let bestAbs = 0;
  for (const [degree, cs] of by) {
    const absMean = cs.reduce((a, c) => a + Math.abs(c), 0) / cs.length;
    if (absMean < MOST_OFF_MIN_CENTS || absMean <= bestAbs) continue;
    const mean = cs.reduce((a, c) => a + c, 0) / cs.length;
    const low = cs.filter((c) => c < 0).length;
    const high = cs.filter((c) => c > 0).length;
    const direction = low >= (cs.length * 2) / 3 ? 'flat' : high >= (cs.length * 2) / 3 ? 'sharp' : 'unsteady';
    best = { degree, solfege: SOLFEGE[degree], cents: mean, direction };
    bestAbs = absMean;
  }
  return best;
}
