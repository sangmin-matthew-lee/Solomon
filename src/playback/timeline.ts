import type { HarmonyEvent, NoteEvent, ResolvedScore } from '../model/types';
import { CHORDS_VOICE_ID } from '../model/voices';
import { chordMidis } from '../edit/harmony';

export type DivisiMode = 'both' | 'upper' | 'lower';

export interface PlayNote {
  /** model note ids that sound in this event (several when tied) */
  ids: string[];
  voiceId: string;
  midi: number;
  /** ticks on the unrolled timeline */
  start: number;
  duration: number;
}

export interface Beat {
  tick: number;
  /** first beat of a measure */
  accent: boolean;
}

export interface Timeline {
  notes: PlayNote[]; // sorted by start
  /** metronome beats along the unrolled timeline */
  beats: Beat[];
  /** unrolled start tick of each play-order position */
  posStart: number[];
  total: number;
  order: number[];
}

const tieKey = (n: NoteEvent) => `${n.partId}|${n.staff}|${n.srcVoice}|${n.midi}`;

/**
 * Turn the model into concrete note events along the play order. Driven by the model (not
 * Verovio's MIDI) so split-stem chords and voice-level mixing stay correct.
 */
export function buildTimeline(rs: ResolvedScore, order: number[], divisi: Record<string, DivisiMode> = {}): Timeline {
  const { score, assignment } = rs;
  const byMeasure: NoteEvent[][] = score.measures.map(() => []);
  for (const n of score.notes) if (n.pitch) byMeasure[n.measure]?.push(n);

  // tie links: predecessor / successor with the same pitch that ends exactly where this starts
  const prev = new Map<string, NoteEvent>();
  const next = new Map<string, NoteEvent>();
  const openTies = new Map<string, NoteEvent>();
  for (const n of score.notes) {
    const k = tieKey(n);
    const p = openTies.get(k);
    if (n.tieStop && p && p.onset + p.duration === n.onset) {
      prev.set(n.id, p);
      next.set(p.id, n);
    }
    openTies.delete(k);
    if (n.tieStart) openTies.set(k, n);
  }

  // divisi: which notes a voice drops
  const dropped = new Set<string>(); // `${noteId}|${voiceId}`
  const chords = new Map<string, NoteEvent[]>();
  for (const n of score.notes) if (n.chordId && n.chordSize > 1) {
    if (!chords.has(n.chordId)) chords.set(n.chordId, []);
    chords.get(n.chordId)!.push(n);
  }
  for (const group of chords.values()) {
    const voiceIds = new Set(group.flatMap((n) => assignment.get(n.id) ?? []));
    for (const v of voiceIds) {
      const mode = divisi[v] ?? 'both';
      if (mode === 'both') continue;
      const mine = group.filter((n) => assignment.get(n.id)?.includes(v));
      if (mine.length < 2) continue;
      const keep = mine.reduce((a, b) => (mode === 'upper' ? (b.midi > a.midi ? b : a) : b.midi < a.midi ? b : a));
      for (const n of mine) if (n !== keep) dropped.add(`${n.id}|${v}`);
    }
  }

  const notes: PlayNote[] = [];
  const posStart: number[] = [];
  let t = 0;
  const chordVoice = rs.voices.some((v) => v.id === CHORDS_VOICE_ID);
  const harmByMeasure: HarmonyEvent[][] = score.measures.map(() => []);
  for (const h of score.harmonies ?? []) harmByMeasure[h.measure]?.push(h);
  let carried: HarmonyEvent | null = null;
  order.forEach((mi, pos) => {
    posStart.push(t);
    const m = score.measures[mi];
    if (chordVoice) {
      // each chord sounds until the next symbol or the barline; a chord carries over into
      // following measures that have no symbol at their start
      const hs = harmByMeasure[mi];
      const starts: { h: HarmonyEvent; at: number }[] = hs.map((h) => ({ h, at: h.onset - m.startTick }));
      if (carried && (!starts.length || starts[0].at > 0)) starts.unshift({ h: carried, at: 0 });
      starts.forEach(({ h, at }, i) => {
        const end = starts[i + 1]?.at ?? m.length;
        for (const midi of chordMidis(h)) notes.push({ ids: [h.id], voiceId: CHORDS_VOICE_ID, midi, start: t + at, duration: end - at });
      });
      if (hs.length) carried = hs[hs.length - 1];
    }
    for (const n of byMeasure[mi]) {
      const p = prev.get(n.id);
      // a tie continuation is already covered when its predecessor played just before
      if (p && (p.measure === mi || (pos > 0 && order[pos - 1] === p.measure))) continue;
      const ids = [n.id];
      let dur = n.duration;
      let cur = n;
      let q = pos;
      for (;;) {
        const s = next.get(cur.id);
        if (!s) break;
        if (s.measure === score.measures[order[q]].index) {
          // same measure
        } else if (order[q + 1] === s.measure) q++;
        else break;
        ids.push(s.id);
        dur += s.duration;
        cur = s;
      }
      for (const v of assignment.get(n.id) ?? []) {
        if (dropped.has(`${n.id}|${v}`)) continue;
        notes.push({ ids, voiceId: v, midi: n.midi, start: t + (n.onset - m.startTick), duration: dur });
      }
    }
    t += m.length;
  });
  notes.sort((a, b) => a.start - b.start);
  const beats: Beat[] = [];
  order.forEach((mi, pos) => {
    const m = score.measures[mi];
    const len = beatLength(m.beats, m.beatType, score.ticksPerQuarter);
    // pickups and short measures: count beats back from the barline so the downbeat lines up
    const offset = m.length % len;
    // an opening pickup has no barline before it, so even a whole-beat pickup starts unaccented
    const pickup = mi === 0 && m.length < (m.beats * score.ticksPerQuarter * 4) / m.beatType;
    for (let at = offset; at < m.length; at += len) beats.push({ tick: posStart[pos] + at, accent: at === 0 && !pickup });
  });
  return { notes, beats, posStart, total: t, order };
}

/** Ticks per metronome beat: compound meters (6/8, 9/8, 12/8) click on dotted quarters. */
export function beatLength(beats: number, beatType: number, tpq: number): number {
  const unit = (tpq * 4) / beatType;
  return beatType >= 8 && beats % 3 === 0 && beats > 3 ? unit * 3 : unit;
}

/** Play-order position at an unrolled tick. */
export function posAt(tl: Timeline, tick: number): number {
  let lo = 0;
  let hi = tl.posStart.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.posStart[mid] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
