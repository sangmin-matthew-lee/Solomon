// Note names, octaves and cents for pitch practice (scientific pitch: C4 = middle C, A4 = 440 Hz).
import { hzToMidi } from './pitch';
import { practiceLevel, type PracticeLevel } from './scoring';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const octaveOf = (midi: number) => Math.floor(midi / 12) - 1;
export const pitchClassName = (midi: number) => NAMES[((midi % 12) + 12) % 12];
/** "C#4" */
export const noteName = (midi: number) => pitchClassName(midi) + octaveOf(midi);

export interface HeardNote {
  /** nearest semitone */
  midi: number;
  name: string;
  octave: number;
  /** -50..+50 from that semitone (exactly +50 reads as the upper note at -50) */
  cents: number;
}

export function analyzeHz(hz: number): HeardNote {
  const m = hzToMidi(hz);
  const midi = Math.floor(m + 0.5);
  return { midi, name: noteName(midi), octave: octaveOf(midi), cents: (m - midi) * 100 };
}

export interface TargetComparison {
  /** cents from the target's note name (folded into -600..600), or the raw difference with strict octaves */
  cents: number;
  /** whole octaves away from the target: -1 = one octave lower */
  octaveDiff: number;
  level: PracticeLevel;
  /** within the passing tolerance (and in the right octave when strict) */
  ok: boolean;
}

/** The note name is judged first; the octave is reported separately unless octaves are strict. */
export function compareToTarget(detectedMidi: number, targetMidi: number, strictOctave: boolean, okCents = 50): TargetComparison {
  const raw = (detectedMidi - targetMidi) * 100;
  const octaveDiff = Math.round(raw / 1200);
  const cents = strictOctave ? raw : raw - octaveDiff * 1200;
  return { cents, octaveDiff, level: practiceLevel(Math.abs(cents)), ok: Math.abs(cents) <= okCents };
}
