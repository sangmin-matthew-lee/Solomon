// Sing Along scoring: pure, UI-independent. Times are in ms on the song's timeline.

export type Judgment = 'PERFECT' | 'GREAT' | 'GOOD' | 'NORMAL' | 'BAD';
export const JUDGMENTS: Judgment[] = ['PERFECT', 'GREAT', 'GOOD', 'NORMAL', 'BAD'];

/** Largest |cents| for each judgment; anything above NORMAL is BAD. */
export const THRESHOLDS = { PERFECT: 25, GREAT: 50, GOOD: 100, NORMAL: 200 } as const;
/** Points per note for the 0-100 total (equal weight per note). */
export const POINTS: Record<Judgment, number> = { PERFECT: 100, GREAT: 90, GOOD: 70, NORMAL: 40, BAD: 0 };
/** Display colours (own simple style). */
export const JUDGMENT_COLORS: Record<Judgment, string> = {
  PERFECT: '#1b8a3a',
  GREAT: '#46a35a',
  GOOD: '#8fbf3f',
  NORMAL: '#e0a21b',
  BAD: '#d64541',
};
/** Judgments that keep the combo going. */
export const COMBO_KEEPS: ReadonlySet<Judgment> = new Set(['PERFECT', 'GREAT', 'GOOD']);

/** The start of each note is not scored (attack, scoop): min(GRACE_MS, GRACE_FRACTION of the note). */
export const GRACE_MS = 100;
export const GRACE_FRACTION = 0.3;
/** Notes with less than this left after the grace are too short to judge reliably: not scored. */
export const MIN_SCORED_MS = 80;
/** Frames below these are silence, breath or noise and are ignored. */
export const MIN_CLARITY = 0.8;
export const MIN_RMS = 0.01;

export interface Frame {
  /** frame centre on the song timeline, already shifted by the latency offset */
  ms: number;
  /** detected pitch as fractional MIDI number, 0 = none */
  midi: number;
  clarity: number;
  rms: number;
}

export interface NoteScore {
  /** null = not scored (too short) */
  judgment: Judgment | null;
  /** signed cents of the median frame vs the target, null when nothing was sung */
  cents: number | null;
  /** nothing voiced was sung on this note */
  missed: boolean;
}

export const isVoiced = (f: Frame) => f.midi > 0 && f.clarity >= MIN_CLARITY && f.rms >= MIN_RMS;

/**
 * Signed cents from the target. Without strict octaves the difference is folded into
 * -600..+600, so a man singing the soprano line an octave down is still on pitch.
 */
export function centsOff(detectedMidi: number, targetMidi: number, strictOctave: boolean): number {
  const c = (detectedMidi - targetMidi) * 100;
  if (strictOctave) return c;
  return ((((c + 600) % 1200) + 1200) % 1200) - 600;
}

export function judge(absCents: number): Judgment {
  if (absCents <= THRESHOLDS.PERFECT) return 'PERFECT';
  if (absCents <= THRESHOLDS.GREAT) return 'GREAT';
  if (absCents <= THRESHOLDS.GOOD) return 'GOOD';
  if (absCents <= THRESHOLDS.NORMAL) return 'NORMAL';
  return 'BAD';
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface ScoreNoteOptions {
  startMs: number;
  durationMs: number;
  strictOctave: boolean;
}

/**
 * Judge one note. `targetMidis` has several entries for a divisi chord the singer may take
 * either line of; the closer one counts. Median of signed cents, then its size: centred
 * vibrato cancels out and a short glitch or scoop does not decide the note.
 */
export function scoreNote(targetMidis: number[], frames: Frame[], { startMs, durationMs, strictOctave }: ScoreNoteOptions): NoteScore {
  const grace = Math.min(GRACE_MS, durationMs * GRACE_FRACTION);
  if (durationMs - grace < MIN_SCORED_MS || !targetMidis.length) return { judgment: null, cents: null, missed: false };
  const from = startMs + grace;
  const to = startMs + durationMs;
  const voiced = frames.filter((f) => f.ms >= from && f.ms < to && isVoiced(f));
  if (!voiced.length) return { judgment: 'BAD', cents: null, missed: true };
  let best: number | null = null;
  for (const target of targetMidis) {
    const c = median(voiced.map((f) => centsOff(f.midi, target, strictOctave)));
    if (best === null || Math.abs(c) < Math.abs(best)) best = c;
  }
  return { judgment: judge(Math.abs(best!)), cents: best, missed: false };
}

/** 0-100 total from per-note judgments (equal weight), 2 decimals; null before anything was scored. */
export function totalScore(judgments: Judgment[]): number | null {
  if (!judgments.length) return null;
  return Math.round((judgments.reduce((s, j) => s + POINTS[j], 0) / judgments.length) * 100) / 100;
}

/** Pitch Practice levels (아주 정확 / 좋음 / 괜찮음 / 벗어남): largest |cents| for each. */
export type PracticeLevel = 'excellent' | 'good' | 'okay' | 'off';
export const PRACTICE_THRESHOLDS = { excellent: 25, good: 50, okay: 100 } as const;
export const PRACTICE_COLORS: Record<PracticeLevel, string> = { excellent: '#1b8a3a', good: '#46a35a', okay: '#e0a21b', off: '#d64541' };

export function practiceLevel(absCents: number): PracticeLevel {
  if (absCents <= PRACTICE_THRESHOLDS.excellent) return 'excellent';
  if (absCents <= PRACTICE_THRESHOLDS.good) return 'good';
  if (absCents <= PRACTICE_THRESHOLDS.okay) return 'okay';
  return 'off';
}
