// Sing Along targets: the notes of one voice along the unrolled timeline (repeats, ties and
// divisi already resolved by buildTimeline), with the syllable for that pass.
import type { ResolvedScore } from '../model/types';
import { posAt, type Timeline } from '../playback/timeline';

export interface SingTarget {
  /** unrolled ticks */
  start: number;
  duration: number;
  /** sounding MIDI pitches (after the member's key); several = divisi "both", either counts */
  midis: number[];
  lyric: string;
  /** the note that carries the syllable (the chord tone with the lyric, for chords) */
  noteId: string;
  /** verse shown for this pass (1-based) */
  verse: number;
  /** play-order position */
  pos: number;
}

export function buildTargets(tl: Timeline, rs: ResolvedScore, voiceId: string, semitones: number): SingTarget[] {
  const byId = new Map(rs.score.notes.map((n) => [n.id, n]));
  // which pass through a measure each play-order position is (1 = first time)
  const seen = new Map<number, number>();
  const passAt = tl.order.map((mi) => {
    const p = (seen.get(mi) ?? 0) + 1;
    seen.set(mi, p);
    return p;
  });
  // verses that exist anywhere in the song: a repeat pass without its own verse shows verse 1
  const verses = new Set<number>();
  for (const n of rs.score.notes) n.lyrics.forEach((l, i) => l && verses.add(i + 1));

  const byStart = new Map<number, SingTarget>();
  for (const n of tl.notes) {
    if (n.voiceId !== voiceId) continue;
    const midi = n.midi + semitones;
    const first = byId.get(n.ids[0]);
    const pos = posAt(tl, n.start);
    const pass = passAt[pos] ?? 1;
    const verse = verses.has(pass) ? pass : 1;
    const lyric = first?.lyrics[verse - 1] ?? '';
    const t = byStart.get(n.start);
    if (t) {
      if (!t.midis.includes(midi)) t.midis.push(midi);
      t.duration = Math.max(t.duration, n.duration);
      if (!t.lyric && lyric) {
        // the chord's syllable sits on one of its notes
        t.lyric = lyric;
        t.noteId = n.ids[0];
      }
      continue;
    }
    byStart.set(n.start, { start: n.start, duration: n.duration, midis: [midi], lyric, noteId: n.ids[0], verse, pos });
  }
  const out = [...byStart.values()].sort((a, b) => a.start - b.start);
  for (const t of out) t.midis.sort((a, b) => a - b);
  return out;
}
