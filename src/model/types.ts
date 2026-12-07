// Internal score model: the single source of truth for playback and voice mixing.
// Rendering uses the source MusicXML (with injected note ids) so the two stay linked by id.

export type VoiceLabel = 'S' | 'A' | 'T' | 'B' | 'Piano' | string;

export interface Pitch {
  step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  alter: number;
  octave: number;
}

export interface NoteEvent {
  id: string; // matches the `id` attribute injected into the MusicXML <note>
  partId: string;
  staff: number; // 1-based staff within the part
  srcVoice: string; // MusicXML <voice> value ("1" if absent)
  measure: number; // 0-based measure index
  onset: number; // absolute tick
  duration: number; // ticks
  pitch: Pitch | null; // null = rest (rests are not stored; kept for type completeness)
  midi: number;
  tieStart: boolean;
  tieStop: boolean;
  lyrics: string[]; // index = verse - 1
  chordId: string | null; // notes starting together in one source voice share an id
  chordSize: number; // 1 when not a chord
  chordRank: number; // 0 = top note of the chord
}

export interface Measure {
  index: number;
  label: string; // printed measure number
  startTick: number;
  length: number; // ticks, from time signature (or actual length for pickups)
  beats: number;
  beatType: number;
  keyFifths: number; // first part's key
  repeatStart: boolean;
  repeatEnd: boolean;
  repeatTimes: number; // total passes for a backward repeat (default 2)
  endings: number[]; // volta numbers that apply to this measure
  segno: boolean;
  coda: boolean;
  toCoda: boolean;
  fine: boolean;
  daCapo: boolean;
  dalSegno: boolean;
}

export interface Part {
  id: string;
  name: string;
  staves: number;
  hasLyrics: boolean;
  role: 'vocal' | 'accomp';
  /** Per staff: how many vocal parts are written on it (1 or 2). Only for vocal parts. */
  partsPerStaff: number[];
}

export interface Voice {
  id: string;
  label: VoiceLabel;
  kind: 'vocal' | 'piano';
  partId: string | null; // null for the merged piano voice
  staff: number | null;
  /** For two-part staves: 'upper' | 'lower'; otherwise 'single'. */
  position: 'upper' | 'lower' | 'single';
  color: string;
}

export interface Warning {
  code: string;
  message: string;
  measure?: number;
  partId?: string;
}

export interface Score {
  title: string;
  composer: string;
  ticksPerQuarter: number;
  sourceTempo: number; // first tempo in the file
  measures: Measure[];
  parts: Part[];
  notes: NoteEvent[];
  warnings: Warning[];
  originalKeyFifths: number;
  hasChordSymbols: boolean;
  harmonies: HarmonyEvent[];
}

/** A chord symbol (<harmony>) at an absolute tick. */
export interface HarmonyEvent {
  id: string;
  partId: string;
  measure: number;
  onset: number;
  root: { step: Pitch['step']; alter: number };
  bass: { step: Pitch['step']; alter: number } | null;
  kind: string; // MusicXML kind value, e.g. "major", "minor-seventh"
  text: string; // display text of the kind, e.g. "m7"
}

export interface TransposeSetting {
  /** Target key of the opening, as fifths on the line of fifths (e.g. -1 = F, 2 = D). */
  targetFifths: number;
  /** 'up' or 'down' from the original. */
  direction: 'up' | 'down';
}

/** Everything the leader can change on top of the imported score. */
export interface ScoreSettings {
  tempo: number; // whole-song BPM
  transpose: TransposeSetting | null;
  /** Leader overrides of part roles, partsPerStaff and labels, keyed by part id / voice id. */
  partRoles: Record<string, 'vocal' | 'accomp'>;
  partsPerStaff: Record<string, number[]>;
  voiceLabels: Record<string, string>;
  /** noteId -> voice ids, overriding the automatic assignment. */
  assignments: Record<string, string[]>;
  /** Sing Along karaoke lines: leader overrides per syllable note id (absent in older songs). */
  karaokeBreaks?: Record<string, 'break' | 'join'>;
}

/** Result of applying settings to a score: what the player and editor consume. */
export interface ResolvedScore {
  score: Score;
  settings: ScoreSettings;
  voices: Voice[];
  /** noteId -> voice ids */
  assignment: Map<string, string[]>;
}
