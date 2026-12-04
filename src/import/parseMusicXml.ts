import type { HarmonyEvent, Measure, NoteEvent, Part, Pitch, Score, Warning } from '../model/types';
import { pitchToMidi } from '../model/pitch';

export interface ParseResult {
  score: Score;
  /** Source MusicXML with deterministic `id` attributes on every <note>; fed to Verovio. */
  renderXml: string;
}

export class ImportError extends Error {}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;

function kids(el: Element, name?: string): Element[] {
  return Array.from(el.children).filter((c) => !name || c.tagName === name);
}
function kid(el: Element, name: string): Element | undefined {
  return kids(el, name)[0];
}
function text(el: Element | undefined | null, name: string): string | undefined {
  const k = el ? kid(el, name) : undefined;
  return k?.textContent?.trim() ?? undefined;
}
function num(el: Element | undefined | null, name: string): number | undefined {
  const t = text(el, name);
  if (t === undefined || t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

interface RawMeasure {
  number: string;
  implicit: boolean;
  /** furthest cursor position reached, in ticks */
  actualLength: number;
  beats: number;
  beatType: number;
  keyFifths: number;
  hasNotes: boolean;
  notes: (NoteEvent & { localOnset: number })[];
  flags: Partial<Measure>;
  tempos: number[];
}

/** Parse a MusicXML (score-partwise) string into the internal model. */
export function parseMusicXml(xml: string): ParseResult {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new ImportError('xml-parse');
  }
  const root = doc.documentElement;
  if (root.tagName === 'score-timewise') throw new ImportError('timewise');
  if (root.tagName !== 'score-partwise') throw new ImportError('not-musicxml');

  const warnings: Warning[] = [];

  // --- part list ---------------------------------------------------------
  const partList = kid(root, 'part-list');
  const partNames = new Map<string, string>();
  for (const sp of partList ? kids(partList, 'score-part') : []) {
    const id = sp.getAttribute('id') ?? '';
    const name = text(sp, 'part-name') || text(sp, 'part-abbreviation') || id;
    partNames.set(id, name);
  }
  const partEls = kids(root, 'part');
  if (partEls.length === 0) throw new ImportError('no-parts');

  // --- ticks per quarter: LCM of all divisions ----------------------------
  let tpq = 1;
  for (const d of Array.from(doc.getElementsByTagName('divisions'))) {
    const v = Number(d.textContent);
    if (v > 0 && Number.isInteger(v)) tpq = lcm(tpq, v);
  }

  // --- inject ids ------------------------------------------------------------
  // Ids we assigned earlier are kept, so edits don't disturb voice overrides keyed by note id.
  partEls.forEach((p, pi) => {
    for (const [tag, prefix] of [['note', 'n'], ['harmony', 'h']] as const) {
      const els = Array.from(p.getElementsByTagName(tag));
      const own = new RegExp(`^${prefix}${pi}_(\\d+)$`);
      const seen = new Set<string>();
      let next = 0;
      for (const el of els) {
        const m = own.exec(el.getAttribute('id') ?? '');
        if (m) next = Math.max(next, Number(m[1]) + 1);
      }
      for (const el of els) {
        const id = el.getAttribute('id') ?? '';
        if (own.test(id) && !seen.has(id)) seen.add(id);
        else el.setAttribute('id', `${prefix}${pi}_${next++}`);
      }
    }
  });

  // --- walk parts ------------------------------------------------------------
  const rawParts: { part: Part; measures: RawMeasure[] }[] = [];
  let firstTempo: number | undefined;
  let metronomeTempo: number | undefined;
  let hasChordSymbols = false;
  const harmonies: HarmonyEvent[] = [];

  partEls.forEach((partEl) => {
    const partId = partEl.getAttribute('id') ?? `P${rawParts.length + 1}`;
    let divisions = 1;
    let beats = 4;
    let beatType = 4;
    let keyFifths = 0;
    let staves = 1;
    let hasLyrics = false;
    const measures: RawMeasure[] = [];
    let chordCounter = 0;

    for (const mEl of kids(partEl, 'measure')) {
      const scale = () => tpq / divisions;
      let cursor = 0;
      let maxCursor = 0;
      const rm: RawMeasure = {
        number: mEl.getAttribute('number') ?? String(measures.length + 1),
        implicit: mEl.getAttribute('implicit') === 'yes',
        actualLength: 0,
        beats,
        beatType,
        keyFifths,
        hasNotes: false,
        notes: [],
        flags: {},
        tempos: [],
      };
      // current chord group
      let group: { start: number; minDur: number; id: string; notes: RawMeasure['notes'] } | null = null;
      const closeGroup = () => {
        if (!group) return;
        cursor = group.start + group.minDur;
        group.notes.forEach((n, _i, arr) => {
          n.chordSize = arr.length;
        });
        // rank by pitch, highest first
        const sorted = [...group.notes].sort((a, b) => b.midi - a.midi);
        sorted.forEach((n, i) => (n.chordRank = i));
        if (group.notes.length === 1) group.notes[0].chordId = null;
        group = null;
        maxCursor = Math.max(maxCursor, cursor);
      };

      const handleSound = (s: Element) => {
        const t = s.getAttribute('tempo');
        if (t && Number(t) > 0) rm.tempos.push(Number(t));
        if (s.getAttribute('dacapo') === 'yes') rm.flags.daCapo = true;
        if (s.getAttribute('dalsegno')) rm.flags.dalSegno = true;
        if (s.getAttribute('segno')) rm.flags.segno = true;
        if (s.getAttribute('coda')) rm.flags.coda = true;
        if (s.getAttribute('tocoda')) rm.flags.toCoda = true;
        if (s.getAttribute('fine')) rm.flags.fine = true;
      };

      for (const el of kids(mEl)) {
        switch (el.tagName) {
          case 'attributes': {
            const d = num(el, 'divisions');
            if (d) divisions = d;
            const st = num(el, 'staves');
            if (st) staves = st;
            const key = kid(el, 'key');
            if (key && num(key, 'fifths') !== undefined) {
              keyFifths = num(key, 'fifths')!;
              rm.keyFifths = keyFifths;
            }
            const time = kid(el, 'time');
            if (time && num(time, 'beats') !== undefined) {
              // compound like "3+2" is rare; Number() fails -> keep previous
              beats = num(time, 'beats') ?? beats;
              beatType = num(time, 'beat-type') ?? beatType;
              rm.beats = beats;
              rm.beatType = beatType;
            }
            break;
          }
          case 'backup':
            closeGroup();
            cursor -= (num(el, 'duration') ?? 0) * scale();
            if (cursor < 0) cursor = 0;
            break;
          case 'forward':
            closeGroup();
            cursor += (num(el, 'duration') ?? 0) * scale();
            maxCursor = Math.max(maxCursor, cursor);
            break;
          case 'direction': {
            for (const s of kids(el, 'sound')) handleSound(s);
            const dt = kids(el, 'direction-type');
            for (const d of dt) {
              if (kid(d, 'segno')) rm.flags.segno = true;
              if (kid(d, 'coda')) rm.flags.coda = true;
              const met = kid(d, 'metronome');
              if (met && metronomeTempo === undefined) {
                const pm = num(met, 'per-minute');
                const unit = text(met, 'beat-unit');
                const unitQuarters: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 };
                if (pm && unit && unitQuarters[unit]) {
                  const dotted = kid(met, 'beat-unit-dot') ? 1.5 : 1;
                  metronomeTempo = pm * unitQuarters[unit] * dotted;
                }
              }
            }
            break;
          }
          case 'sound':
            handleSound(el);
            break;
          case 'harmony': {
            hasChordSymbols = true;
            closeGroup();
            const root = kid(el, 'root');
            const bass = kid(el, 'bass');
            const kindEl = kid(el, 'kind');
            if (root) {
              harmonies.push({
                id: el.getAttribute('id')!,
                partId,
                measure: measures.length,
                onset: cursor, // local for now; made absolute below
                root: { step: text(root, 'root-step') as Pitch['step'], alter: num(root, 'root-alter') ?? 0 },
                bass: bass ? { step: text(bass, 'bass-step') as Pitch['step'], alter: num(bass, 'bass-alter') ?? 0 } : null,
                kind: kindEl?.textContent?.trim() || 'major',
                text: kindEl?.getAttribute('text') ?? '',
              });
            }
            break;
          }
          case 'barline': {
            const rep = kid(el, 'repeat');
            if (rep?.getAttribute('direction') === 'forward') rm.flags.repeatStart = true;
            if (rep?.getAttribute('direction') === 'backward') {
              rm.flags.repeatEnd = true;
              const times = Number(rep.getAttribute('times'));
              rm.flags.repeatTimes = times > 0 ? times : 2;
            }
            const ending = kid(el, 'ending');
            if (ending && ending.getAttribute('type') === 'start') {
              const nums = (ending.getAttribute('number') ?? '')
                .split(/[,\s]+/)
                .map(Number)
                .filter((x) => x > 0);
              rm.flags.endings = nums;
            }
            for (const s of kids(el, 'sound')) handleSound(s);
            if (kid(el, 'segno')) rm.flags.segno = true;
            if (kid(el, 'coda')) rm.flags.coda = true;
            break;
          }
          case 'note': {
            const isChord = !!kid(el, 'chord');
            if (kid(el, 'grace')) break; // no playback time
            // cue notes take time like a rest but are not sung/played
            const dur = (num(el, 'duration') ?? 0) * scale();
            if (!isChord || !group) {
              closeGroup();
              group = { start: cursor, minDur: dur, id: `${partId}c${chordCounter++}`, notes: [] };
            } else {
              group.minDur = Math.min(group.minDur, dur);
            }
            const pitchEl = kid(el, 'pitch');
            if (!pitchEl || kid(el, 'rest') || kid(el, 'cue')) break; // rest/cue: group still advances the cursor
            const step = text(pitchEl, 'step') as Pitch['step'];
            const pitch: Pitch = { step, alter: num(pitchEl, 'alter') ?? 0, octave: num(pitchEl, 'octave') ?? 4 };
            const ties = kids(el, 'tie').map((t) => t.getAttribute('type'));
            const notationsTied = kids(el, 'notations').flatMap((n) => kids(n, 'tied').map((t) => t.getAttribute('type')));
            const lyrics: string[] = [];
            kids(el, 'lyric').forEach((ly, i) => {
              const verse = Number(ly.getAttribute('number')) || i + 1;
              const t = kids(ly, 'text')
                .map((x) => x.textContent ?? '')
                .join(' ');
              if (t) {
                lyrics[verse - 1] = t;
                hasLyrics = true;
              }
            });
            const n: NoteEvent & { localOnset: number } = {
              id: el.getAttribute('id')!,
              partId,
              staff: num(el, 'staff') ?? 1,
              srcVoice: text(el, 'voice') ?? '1',
              measure: measures.length,
              onset: 0,
              localOnset: group.start,
              duration: dur,
              pitch,
              midi: pitchToMidi(pitch),
              tieStart: ties.includes('start') || notationsTied.includes('start'),
              tieStop: ties.includes('stop') || notationsTied.includes('stop'),
              lyrics: Array.from(lyrics, (x) => x ?? ''),
              chordId: group.id,
              chordSize: 1,
              chordRank: 0,
            };
            group.notes.push(n);
            rm.notes.push(n);
            rm.hasNotes = true;
            break;
          }
          default:
            break;
        }
      }
      closeGroup();
      rm.actualLength = maxCursor;
      measures.push(rm);
    }

    rawParts.push({
      part: {
        id: partId,
        name: partNames.get(partId) ?? partId,
        staves,
        hasLyrics,
        role: hasLyrics ? 'vocal' : 'accomp',
        partsPerStaff: Array(staves).fill(1),
      },
      measures,
    });
  });

  // --- rule 4: drop trailing empty measures that exist in only some parts -----
  const minCount = Math.min(...rawParts.map((p) => p.measures.length));
  rawParts.forEach((rp, pi) => {
    while (rp.measures.length > minCount && !rp.measures[rp.measures.length - 1].hasNotes) {
      const dropped = rp.measures.pop()!;
      kids(partEls[pi], 'measure')[rp.measures.length]?.remove(); // keep the rendered score in step
      warnings.push({
        code: 'trailing-empty-measure',
        message: `Dropped empty trailing measure ${dropped.number} that only exists in ${rp.part.name}`,
        partId: rp.part.id,
        measure: rp.measures.length,
      });
    }
  });
  const measureCount = Math.max(...rawParts.map((p) => p.measures.length));
  // measure ids (first part) let clicks on the rendered score map back to measure indices
  kids(partEls[0], 'measure').forEach((m, i) => m.setAttribute('id', `m${i}`));

  // --- global measures ---------------------------------------------------------
  const measures: Measure[] = [];
  let tick = 0;
  for (let i = 0; i < measureCount; i++) {
    const ref = rawParts.find((p) => p.measures[i])!.measures[i];
    const nominal = Math.round((ref.beats * 4 * tpq) / ref.beatType);
    let length = nominal;
    const isPickup = rawParts.some((p) => p.measures[i]?.implicit);
    if (isPickup) {
      const actual = Math.max(...rawParts.map((p) => p.measures[i]?.actualLength ?? 0));
      if (actual > 0 && actual < nominal) length = actual;
    }
    const flags: Partial<Measure> = {};
    for (const rp of rawParts) {
      const f = rp.measures[i]?.flags;
      if (!f) continue;
      for (const [k, v] of Object.entries(f)) {
        if (k === 'endings') {
          if (!flags.endings?.length) flags.endings = v as number[];
        } else if (k === 'repeatTimes') flags.repeatTimes = Math.max(flags.repeatTimes ?? 0, v as number);
        else (flags as Record<string, unknown>)[k] = (flags as Record<string, unknown>)[k] || v;
      }
    }
    measures.push({
      index: i,
      label: ref.number,
      startTick: tick,
      length,
      beats: ref.beats,
      beatType: ref.beatType,
      keyFifths: rawParts[0].measures[i]?.keyFifths ?? ref.keyFifths,
      repeatStart: !!flags.repeatStart,
      repeatEnd: !!flags.repeatEnd,
      repeatTimes: flags.repeatTimes ?? 2,
      endings: flags.endings ?? [],
      segno: !!flags.segno,
      coda: !!flags.coda,
      toCoda: !!flags.toCoda,
      fine: !!flags.fine,
      daCapo: !!flags.daCapo,
      dalSegno: !!flags.dalSegno,
    });
    tick += length;
  }
  // volta ranges: an ending starts at one measure and continues until its stop; propagate
  {
    let current: number[] = [];
    kids(partEls[0], 'measure').forEach((mEl, i) => {
      if (!measures[i]) return;
      const endings = kids(mEl, 'barline').flatMap((b) => kids(b, 'ending'));
      if (endings.some((e) => e.getAttribute('type') === 'start')) current = measures[i].endings;
      if (current.length) measures[i].endings = current;
      if (endings.some((e) => e.getAttribute('type') === 'stop' || e.getAttribute('type') === 'discontinue')) current = [];
    });
  }

  // --- measure length check (after the split-stem fix) -----------------------
  for (const rp of rawParts) {
    rp.measures.forEach((m, i) => {
      const expected = measures[i]?.length;
      if (expected === undefined) return;
      if (m.actualLength !== expected && !(m.actualLength === 0 && !m.hasNotes) && !m.implicit) {
        // a final measure may legitimately be short (pickup complement); still worth a warning
        warnings.push({
          code: 'measure-length',
          message: `${rp.part.name} m${m.number}: ${m.actualLength / tpq} beats, expected ${expected / tpq}`,
          partId: rp.part.id,
          measure: i,
        });
      }
    });
  }

  // --- notes with absolute onsets ------------------------------------------------
  const notes: NoteEvent[] = [];
  for (const rp of rawParts) {
    rp.measures.forEach((m, i) => {
      for (const n of m.notes) {
        const { localOnset, ...rest } = n;
        notes.push({ ...rest, measure: i, onset: measures[i].startTick + localOnset });
      }
    });
  }
  notes.sort((a, b) => a.onset - b.onset || b.midi - a.midi);
  const keptHarmonies = harmonies
    .filter((h) => measures[h.measure])
    .map((h) => ({ ...h, onset: measures[h.measure].startTick + h.onset }))
    .sort((a, b) => a.onset - b.onset);

  // --- tempo -----------------------------------------------------------------------
  const allTempos: { measure: number; tempo: number }[] = [];
  rawParts.forEach((rp) => rp.measures.forEach((m, i) => m.tempos.forEach((t) => allTempos.push({ measure: i, tempo: t }))));
  allTempos.sort((a, b) => a.measure - b.measure);
  firstTempo = allTempos[0]?.tempo ?? metronomeTempo;
  const ignored = allTempos.filter((t) => t.tempo !== firstTempo);
  if (ignored.length) {
    const ms = [...new Set(ignored.map((t) => measures[t.measure]?.label))].join(', ');
    warnings.push({ code: 'tempo-change-ignored', message: `Tempo changes ignored (m${ms}); playing the whole song at ${firstTempo} BPM` });
  }

  const title =
    text(kid(root, 'work') ?? null, 'work-title') ||
    text(root, 'movement-title') ||
    Array.from(root.getElementsByTagName('credit-words'))[0]?.textContent?.trim() ||
    'Untitled';
  const composerEl = Array.from(root.getElementsByTagName('creator')).find((c) => c.getAttribute('type') === 'composer');

  const score: Score = {
    title: title.trim(),
    composer: composerEl?.textContent?.trim() ?? '',
    ticksPerQuarter: tpq,
    sourceTempo: firstTempo ?? 100,
    measures,
    parts: rawParts.map((p) => p.part),
    notes,
    warnings,
    originalKeyFifths: measures[0]?.keyFifths ?? 0,
    hasChordSymbols,
    harmonies: keptHarmonies,
  };

  return { score, renderXml: new XMLSerializer().serializeToString(doc) };
}
