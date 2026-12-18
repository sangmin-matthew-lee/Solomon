import type { NoteEvent, Part, ResolvedScore, Score, ScoreSettings, Voice } from './types';

export const PIANO_VOICE_ID = 'piano';
/** Block chords played from chord symbols, only for scores without a written accompaniment. */
export const CHORDS_VOICE_ID = 'chords';

/** Stained-glass part colours (same as --part-s/a/t/b in index.css); white text on them stays readable. */
export const PART_COLORS = { S: '#b0263f', A: '#a35f07', T: '#18794e', B: '#1e5aa8' } as const;
const LABEL_COLORS: Record<string, string> = {
  ...PART_COLORS,
  Piano: '#667085',
  Chords: '#667085',
};
const EXTRA_COLORS = ['#6d3fc0', '#0e7490', '#8a4b14', '#8e2c6e', '#44557a'];

const NAME_PATTERNS: { re: RegExp; labels: string[] }[] = [
  // two parts on one staff
  { re: /^(s\.?\s*[/&+]?\s*a\.?|soprano\s*[/&+]?\s*alto|women|female|여성|여|소프라노\s*[/&+·]?\s*알토)$/i, labels: ['S', 'A'] },
  { re: /^(t\.?\s*[/&+]?\s*b\.?|tenor\s*[/&+]?\s*bass|men|male|남성|남|테너\s*[/&+·]?\s*베이스)$/i, labels: ['T', 'B'] },
  // single parts
  { re: /^(s|s\.|sop\.?|soprano|sopr\.?|소프라노|소프)(\s*\d)?$/i, labels: ['S'] },
  { re: /^(a|a\.|alt\.?|alto|알토)(\s*\d)?$/i, labels: ['A'] },
  { re: /^(t|t\.|ten\.?|tenor|테너|테노)(\s*\d)?$/i, labels: ['T'] },
  { re: /^(b|b\.|bas\.?|bass|baritone|bar\.?|베이스|바리톤)(\s*\d)?$/i, labels: ['B'] },
];
const ACCOMP_RE = /(piano|pno|r\.?\s*h\.?|l\.?\s*h\.?|organ|keyboard|피아노|반주|오르간|guitar|기타)/i;
const MELODY_RE = /^(melody|lead|vocals?|voice|멜로디|선율|주선율|보컬)$/i;

export function guessLabels(name: string): string[] | null {
  const n = name.trim();
  for (const p of NAME_PATTERNS) if (p.re.test(n)) return p.labels;
  return null;
}

export function defaultRole(part: Part): 'vocal' | 'accomp' {
  if (ACCOMP_RE.test(part.name)) return 'accomp';
  if (guessLabels(part.name) || MELODY_RE.test(part.name.trim())) return 'vocal';
  return part.hasLyrics ? 'vocal' : 'accomp';
}

/** Staff holds two vocal parts by default when its name says so, or it has two <voice>s with notes. */
export function defaultPartsPerStaff(part: Part, notes: NoteEvent[]): number[] {
  const nameTwo = (guessLabels(part.name)?.length ?? 0) === 2;
  return Array.from({ length: part.staves }, (_, i) => {
    if (nameTwo) return 2;
    const voices = new Set(notes.filter((n) => n.partId === part.id && n.staff === i + 1).map((n) => n.srcVoice));
    return voices.size >= 2 ? 2 : 1;
  });
}

export function defaultSettings(score: Score): ScoreSettings {
  return {
    tempo: score.sourceTempo,
    transpose: null,
    partRoles: {},
    partsPerStaff: {},
    voiceLabels: {},
    assignments: {},
  };
}

export function staffVoiceId(partId: string, staff: number, position: Voice['position']): string {
  return position === 'single' ? `${partId}-${staff}` : `${partId}-${staff}-${position === 'upper' ? 'u' : 'l'}`;
}

/**
 * Apply the leader's settings to an imported score: build the mixer voices and assign
 * every note to one or more voices (§5 rule 1).
 */
export function resolveScore(score: Score, settings: ScoreSettings): ResolvedScore {
  const voices: Voice[] = [];
  const assignment = new Map<string, string[]>();
  const notesByPart = new Map<string, NoteEvent[]>();
  for (const n of score.notes) {
    if (!notesByPart.has(n.partId)) notesByPart.set(n.partId, []);
    notesByPart.get(n.partId)!.push(n);
  }

  let hasPiano = false;
  for (const part of score.parts) {
    const role = settings.partRoles[part.id] ?? defaultRole(part);
    const notes = notesByPart.get(part.id) ?? [];
    if (role === 'accomp') {
      hasPiano = true;
      for (const n of notes) assignment.set(n.id, [PIANO_VOICE_ID]);
      continue;
    }
    const pps = settings.partsPerStaff[part.id] ?? defaultPartsPerStaff(part, notes);
    const guessed = guessLabels(part.name);
    for (let staff = 1; staff <= part.staves; staff++) {
      const staffNotes = notes.filter((n) => n.staff === staff);
      const two = (pps[staff - 1] ?? 1) >= 2;
      const suffix = part.staves > 1 ? ` ${staff}` : '';
      if (!two) {
        const id = staffVoiceId(part.id, staff, 'single');
        voices.push({
          id,
          label: guessed?.length === 1 && part.staves === 1 ? guessed[0] : `${part.name}${suffix}`,
          kind: 'vocal',
          partId: part.id,
          staff,
          position: 'single',
          color: '',
        });
        for (const n of staffNotes) assignment.set(n.id, [id]);
        continue;
      }
      const up = staffVoiceId(part.id, staff, 'upper');
      const lo = staffVoiceId(part.id, staff, 'lower');
      voices.push(
        { id: up, label: guessed?.length === 2 ? guessed[0] : `${part.name}${suffix} ↑`, kind: 'vocal', partId: part.id, staff, position: 'upper', color: '' },
        { id: lo, label: guessed?.length === 2 ? guessed[1] : `${part.name}${suffix} ↓`, kind: 'vocal', partId: part.id, staff, position: 'lower', color: '' },
      );
      assignTwoPartStaff(staffNotes, up, lo, assignment);
    }
  }
  if (hasPiano) {
    voices.push({ id: PIANO_VOICE_ID, label: 'Piano', kind: 'piano', partId: null, staff: null, position: 'single', color: '' });
  } else if ((score.harmonies ?? []).length > 0) {
    voices.push({ id: CHORDS_VOICE_ID, label: 'Chords', kind: 'piano', partId: null, staff: null, position: 'single', color: '' });
  }

  labelByRange(voices, score.notes, assignment);
  for (const v of voices) if (settings.voiceLabels[v.id]) v.label = settings.voiceLabels[v.id];

  // leader overrides
  const valid = new Set(voices.map((v) => v.id));
  for (const [noteId, ids] of Object.entries(settings.assignments)) {
    const ok = ids.filter((id) => valid.has(id));
    if (assignment.has(noteId) && ok.length) assignment.set(noteId, ok);
  }

  let extra = 0;
  for (const v of voices) v.color = LABEL_COLORS[v.label] ?? EXTRA_COLORS[extra++ % EXTRA_COLORS.length];

  return { score, settings, voices, assignment };
}

/** §5 rules 1.2–1.4 for a staff that holds two vocal parts. */
function assignTwoPartStaff(notes: NoteEvent[], up: string, lo: string, out: Map<string, string[]>) {
  const byMeasure = new Map<number, NoteEvent[]>();
  for (const n of notes) {
    if (!byMeasure.has(n.measure)) byMeasure.set(n.measure, []);
    byMeasure.get(n.measure)!.push(n);
  }
  for (const ms of byMeasure.values()) {
    const srcVoices = [...new Set(ms.map((n) => n.srcVoice))].sort((a, b) => Number(a) - Number(b));
    if (srcVoices.length >= 2) {
      // rule 1.2: first <voice> is the upper part, any others the lower
      for (const n of ms) out.set(n.id, [n.srcVoice === srcVoices[0] ? up : lo]);
      continue;
    }
    // rules 1.3 / 1.4: chords split top/bottom, single notes are unisons
    for (const n of ms) {
      if (n.chordSize <= 1) out.set(n.id, [up, lo]);
      else out.set(n.id, [n.chordRank === 0 ? up : lo]);
    }
  }
}

/** When there are exactly four unlabelled vocal voices, call them S/A/T/B by average pitch. */
function labelByRange(voices: Voice[], notes: NoteEvent[], assignment: Map<string, string[]>) {
  const vocal = voices.filter((v) => v.kind === 'vocal');
  const known = new Set(vocal.map((v) => v.label).filter((l) => ['S', 'A', 'T', 'B'].includes(l)));
  if (known.size === 4) return;
  if (vocal.length !== 4 || known.size > 0) return;
  const avg = new Map<string, number>();
  for (const v of vocal) {
    const ns = notes.filter((n) => assignment.get(n.id)?.includes(v.id));
    avg.set(v.id, ns.reduce((s, n) => s + n.midi, 0) / Math.max(ns.length, 1));
  }
  [...vocal].sort((a, b) => avg.get(b.id)! - avg.get(a.id)!).forEach((v, i) => (v.label = ['S', 'A', 'T', 'B'][i]));
}

/** Voices offered by the "my part" preset buttons. */
export function presetVoice(voices: Voice[], label: 'S' | 'A' | 'T' | 'B'): Voice | undefined {
  return voices.find((v) => v.label === label);
}
