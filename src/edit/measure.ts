// Read a MusicXML <measure> into per-voice event streams and write it back.
// All times here are in the part's <divisions> units.

export const kids = (el: Element, name?: string) => Array.from(el.children).filter((c) => !name || c.tagName === name);
export const kid = (el: Element, name: string) => kids(el, name)[0] as Element | undefined;
const num = (el: Element | undefined, name: string) => {
  const k = el ? kid(el, name) : undefined;
  return k ? Number(k.textContent) : undefined;
};

export interface MEvent {
  onset: number;
  dur: number; // how far the voice cursor advances (shortest note of a chord)
  els: Element[]; // chord members (first has no <chord/>) or a single rest
  pre: Element[]; // grace notes written before it
  voice: string;
  staff: string;
}

export interface MItem {
  onset: number;
  el: Element;
}

export interface MeasureContent {
  leftBarline: Element[];
  lead: Element[]; // attributes/print/etc. before time starts
  items: MItem[]; // directions, harmonies, mid-measure attributes …
  events: MEvent[];
  rightBarline: Element[];
}

export interface PartContext {
  divisions: number;
  beats: number;
  beatType: number;
  fifths: number;
  staves: number;
}

/** Attributes in effect at the start of `measure` (walks the part from the beginning). */
export function contextAt(part: Element, measure: Element): PartContext {
  const ctx: PartContext = { divisions: 1, beats: 4, beatType: 4, fifths: 0, staves: 1 };
  for (const m of kids(part, 'measure')) {
    for (const a of kids(m, 'attributes')) {
      if (m === measure && kids(m).indexOf(a) > firstNoteIndex(m)) break; // mid-measure changes come later
      ctx.divisions = num(a, 'divisions') ?? ctx.divisions;
      ctx.staves = num(a, 'staves') ?? ctx.staves;
      const key = kid(a, 'key');
      if (key && num(key, 'fifths') !== undefined) ctx.fifths = num(key, 'fifths')!;
      const time = kid(a, 'time');
      if (time && num(time, 'beats')) {
        ctx.beats = num(time, 'beats')!;
        ctx.beatType = num(time, 'beat-type') ?? 4;
      }
    }
    if (m === measure) break;
  }
  return ctx;
}

function firstNoteIndex(m: Element) {
  const i = kids(m).findIndex((c) => c.tagName === 'note');
  return i < 0 ? Infinity : i;
}

export const measureLength = (ctx: PartContext) => Math.round((ctx.beats * 4 * ctx.divisions) / ctx.beatType);

export function readMeasure(measure: Element): MeasureContent {
  const c: MeasureContent = { leftBarline: [], lead: [], items: [], events: [], rightBarline: [] };
  let cursor = 0;
  let timeStarted = false;
  let group: MEvent | null = null;
  let grace: Element[] = [];
  const close = () => {
    if (group) cursor = group.onset + group.dur;
    group = null;
  };
  for (const el of kids(measure)) {
    if (el.tagName === 'note') {
      // grace notes take no time; cue notes do (they have a <duration>) and are ordinary events here
      if (kid(el, 'grace')) {
        close();
        grace.push(el);
        continue;
      }
      timeStarted = true;
      const d = num(el, 'duration') ?? 0;
      if (kid(el, 'chord') && group) {
        group.els.push(el);
        group.dur = Math.min(group.dur, d);
        continue;
      }
      close();
      group = { onset: cursor, dur: d, els: [el], pre: grace, voice: kid(el, 'voice')?.textContent ?? '1', staff: kid(el, 'staff')?.textContent ?? '1' };
      grace = [];
      c.events.push(group);
      continue;
    }
    close();
    if (el.tagName === 'backup') {
      cursor = Math.max(0, cursor - (num(el, 'duration') ?? 0));
      timeStarted = true;
    } else if (el.tagName === 'forward') {
      cursor += num(el, 'duration') ?? 0;
      timeStarted = true;
    } else if (el.tagName === 'barline') {
      (el.getAttribute('location') === 'left' ? c.leftBarline : c.rightBarline).push(el);
    } else if (!timeStarted && el.tagName !== 'direction' && el.tagName !== 'harmony') {
      c.lead.push(el);
    } else {
      c.items.push({ onset: cursor, el });
    }
  }
  close();
  if (grace.length) c.items.push(...grace.map((el) => ({ onset: cursor, el })));
  return c;
}

const voiceKey = (e: Pick<MEvent, 'voice' | 'staff'>) => `${e.staff}|${e.voice}`;

function el(doc: Document, name: string, text?: string) {
  const e = doc.createElement(name);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Write events back as MusicXML: voices one after another, joined with <backup>. */
export function writeMeasure(measure: Element, c: MeasureContent) {
  const doc = measure.ownerDocument;
  while (measure.firstChild) measure.removeChild(measure.firstChild);
  const append = (e: Element) => measure.appendChild(e);
  c.leftBarline.forEach(append);
  c.lead.forEach(append);

  const order: string[] = [];
  for (const e of c.events) if (!order.includes(voiceKey(e))) order.push(voiceKey(e));
  const items = [...c.items].sort((a, b) => a.onset - b.onset);
  let itemIdx = 0;
  let cursor = 0;
  const forward = (to: number, v: { voice: string; staff: string }) => {
    if (to <= cursor) return;
    const f = el(doc, 'forward');
    f.appendChild(el(doc, 'duration', String(to - cursor)));
    f.appendChild(el(doc, 'voice', v.voice));
    f.appendChild(el(doc, 'staff', v.staff));
    append(f);
    cursor = to;
  };
  const backupTo0 = () => {
    if (cursor <= 0) return;
    const b = el(doc, 'backup');
    b.appendChild(el(doc, 'duration', String(cursor)));
    append(b);
    cursor = 0;
  };

  if (!order.length) {
    for (const it of items) append(it.el);
  }
  order.forEach((key, vi) => {
    backupTo0();
    const evs = c.events.filter((e) => voiceKey(e) === key).sort((a, b) => a.onset - b.onset);
    for (const ev of evs) {
      if (vi === 0) {
        while (itemIdx < items.length && items[itemIdx].onset <= ev.onset) {
          forward(items[itemIdx].onset, ev);
          append(items[itemIdx++].el);
        }
      }
      forward(ev.onset, ev);
      ev.pre.forEach(append);
      ev.els.forEach((n, i) => {
        const ch = kid(n, 'chord');
        if (i === 0 && ch) ch.remove();
        if (i > 0 && !ch) n.insertBefore(el(doc, 'chord'), n.firstChild);
        append(n);
      });
      cursor = ev.onset + ev.dur;
    }
    if (vi === 0) {
      const v = evs[evs.length - 1] ?? { voice: '1', staff: '1' };
      while (itemIdx < items.length) {
        forward(items[itemIdx].onset, v);
        append(items[itemIdx++].el);
      }
    }
  });
  c.rightBarline.forEach(append);
}

// --- durations -------------------------------------------------------------------------

const TYPES: [string, number][] = [
  ['whole', 4],
  ['half', 2],
  ['quarter', 1],
  ['eighth', 0.5],
  ['16th', 0.25],
  ['32nd', 0.125],
  ['64th', 0.0625],
];

/** Note type + dots for a duration, or null if it needs a tie/tuplet. */
export function typeFor(dur: number, divisions: number): { type: string; dots: number } | null {
  const q = dur / divisions;
  for (const [type, base] of TYPES) {
    for (let dots = 0; dots <= 2; dots++) {
      const v = base * (2 - 1 / 2 ** dots);
      if (Math.abs(v - q) < 1e-9) return { type, dots };
    }
  }
  return null;
}

/** Split a span into representable durations, largest first (for rests). */
export function splitSpan(dur: number, divisions: number): number[] {
  const out: number[] = [];
  let left = dur;
  const values = TYPES.flatMap(([, b]) => [b * 1.5, b]).map((q) => q * divisions).filter((v) => Number.isInteger(v) && v > 0);
  values.sort((a, b) => b - a);
  while (left > 0) {
    const v = values.find((x) => x <= left);
    if (!v) {
      out.push(left); // finer than a 64th: keep as-is
      break;
    }
    out.push(v);
    left -= v;
  }
  return out;
}

/** Set <duration>, <type> and <dot>s on a note element. Returns false if not representable. */
export function setNoteDuration(n: Element, dur: number, divisions: number): boolean {
  const t = typeFor(dur, divisions);
  const doc = n.ownerDocument;
  let d = kid(n, 'duration');
  if (!d) {
    d = el(doc, 'duration');
    const after = kid(n, 'pitch') ?? kid(n, 'rest') ?? kid(n, 'unpitched');
    n.insertBefore(d, after ? after.nextSibling : n.firstChild);
  }
  d.textContent = String(dur);
  kids(n, 'dot').forEach((x) => x.remove());
  if (!t) return false;
  let typeEl = kid(n, 'type');
  if (!typeEl) {
    typeEl = el(doc, 'type');
    const before = ['stem', 'notehead', 'staff', 'beam', 'notations', 'lyric', 'accidental', 'time-modification'].map((k) => kid(n, k)).find(Boolean);
    const voice = kid(n, 'voice');
    n.insertBefore(typeEl, voice ? voice.nextSibling : before ?? null);
  }
  typeEl.textContent = t.type;
  for (let i = 0; i < t.dots; i++) n.insertBefore(el(doc, 'dot'), typeEl.nextSibling);
  if (kid(n, 'rest')?.getAttribute('measure') === 'yes') kid(n, 'rest')!.removeAttribute('measure');
  return true;
}

export function makeRest(doc: Document, dur: number, divisions: number, voice: string, staff: string): Element {
  const n = el(doc, 'note');
  n.appendChild(el(doc, 'rest'));
  n.appendChild(el(doc, 'duration', String(dur)));
  n.appendChild(el(doc, 'voice', voice));
  n.appendChild(el(doc, 'type', 'quarter'));
  n.appendChild(el(doc, 'staff', staff));
  setNoteDuration(n, dur, divisions);
  return n;
}

export function restEvents(doc: Document, from: number, to: number, divisions: number, voice: string, staff: string): MEvent[] {
  const out: MEvent[] = [];
  let t = from;
  for (const d of splitSpan(to - from, divisions)) {
    out.push({ onset: t, dur: d, els: [makeRest(doc, d, divisions, voice, staff)], pre: [], voice, staff });
    t += d;
  }
  return out;
}

export const isRestEvent = (e: MEvent) => e.els.length === 1 && !!kid(e.els[0], 'rest');
export const isTuplet = (e: MEvent) => e.els.some((n) => kid(n, 'time-modification'));
