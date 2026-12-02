import type { Pitch, TransposeSetting } from '../model/types';
import {
  type Interval,
  fifthsToSpelling,
  intervalBetweenKeys,
  pitchFifths,
  simplestKey,
  transposePitch,
} from '../model/pitch';

const kids = (el: Element, name?: string) => Array.from(el.children).filter((c) => !name || c.tagName === name);
const kid = (el: Element, name: string) => kids(el, name)[0] as Element | undefined;

/** Interval for each key area, given the opening key and the leader's choice. */
export function keyAreaInterval(
  openingFifths: number,
  areaFifths: number,
  setting: TransposeSetting,
): Interval {
  const base = intervalBetweenKeys(openingFifths, setting.targetFifths, setting.direction);
  if (areaFifths === openingFifths) return base;
  // later key areas: keep the sound, re-spell to the simplest key (ties follow the leader's spelling)
  const transposed = areaFifths + base.fifths;
  const prefer = setting.targetFifths < 0 ? 'flat' : 'sharp';
  const best = simplestKey(transposed, prefer);
  return { fifths: base.fifths + (best - transposed), semitones: base.semitones };
}

export function semitoneShift(openingFifths: number, setting: TransposeSetting | null): number {
  if (!setting) return 0;
  return intervalBetweenKeys(openingFifths, setting.targetFifths, setting.direction).semitones;
}

const ACC_NAMES: Record<number, string> = { [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };
const AFTER_ACCIDENTAL = ['time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play', 'listen'];

function setChild(parent: Element, name: string, value: string | null, before?: string[]) {
  let el = kid(parent, name);
  if (value === null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = parent.ownerDocument.createElement(name);
    const ref = before ? kids(parent).find((c) => before.includes(c.tagName)) : undefined;
    parent.insertBefore(el, ref ?? null);
  }
  el.textContent = value;
}

function keyAlterFor(step: Pitch['step'], fifths: number): number {
  const order: Pitch['step'][] = fifths >= 0 ? ['F', 'C', 'G', 'D', 'A', 'E', 'B'] : ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
  const n = Math.abs(fifths);
  let alter = 0;
  for (let i = 0; i < n; i++) if (order[i % 7] === step) alter += fifths >= 0 ? 1 : -1;
  return alter;
}

function transposeHarmonyStep(parent: Element, stepTag: string, alterTag: string, iv: Interval) {
  const stepEl = kid(parent, stepTag);
  if (!stepEl) return;
  const step = stepEl.textContent!.trim() as Pitch['step'];
  const alter = Number(kid(parent, alterTag)?.textContent ?? 0);
  const sp = fifthsToSpelling(pitchFifths(step, alter) + iv.fifths);
  stepEl.textContent = sp.step;
  setChild(parent, alterTag, sp.alter === 0 ? null : String(sp.alter));
  const a = kid(parent, alterTag);
  if (a) parent.insertBefore(a, stepEl.nextSibling); // keep schema order: step, alter
}

/**
 * Transpose a MusicXML document in place: notes, key signatures, chord symbols, and
 * recomputed accidentals. Note ids are untouched so the model ↔ SVG link stays intact.
 */
export function transposeDocument(doc: Document, openingFifths: number, setting: TransposeSetting) {
  for (const part of Array.from(doc.getElementsByTagName('part'))) {
    let areaFifths = openingFifths;
    let iv = keyAreaInterval(openingFifths, areaFifths, setting);
    let writtenKey = openingFifths + iv.fifths;
    // accidental state carried across barlines only through ties
    const lastPitchByVoice = new Map<string, Pitch>();

    for (const measure of kids(part, 'measure')) {
      const state = new Map<string, number>(); // `${staff}:${step}${octave}` -> alter in effect
      for (const el of kids(measure)) {
        if (el.tagName === 'attributes') {
          const key = kid(el, 'key');
          const f = key ? kid(key, 'fifths') : undefined;
          if (key && f) {
            areaFifths = Number(f.textContent);
            iv = keyAreaInterval(openingFifths, areaFifths, setting);
            writtenKey = areaFifths + iv.fifths;
            f.textContent = String(writtenKey);
            kid(key, 'cancel')?.remove();
            state.clear();
          }
        } else if (el.tagName === 'harmony') {
          const root = kid(el, 'root');
          if (root) transposeHarmonyStep(root, 'root-step', 'root-alter', iv);
          const bass = kid(el, 'bass');
          if (bass) transposeHarmonyStep(bass, 'bass-step', 'bass-alter', iv);
        } else if (el.tagName === 'note') {
          const pitchEl = kid(el, 'pitch');
          if (!pitchEl) continue;
          const src: Pitch = {
            step: kid(pitchEl, 'step')!.textContent!.trim() as Pitch['step'],
            alter: Number(kid(pitchEl, 'alter')?.textContent ?? 0),
            octave: Number(kid(pitchEl, 'octave')!.textContent),
          };
          const p = transposePitch(src, iv);
          kid(pitchEl, 'step')!.textContent = p.step;
          setChild(pitchEl, 'alter', p.alter === 0 ? null : String(p.alter), ['octave']);
          kid(pitchEl, 'octave')!.textContent = String(p.octave);

          // accidental display
          const staff = kid(el, 'staff')?.textContent ?? '1';
          const voice = kid(el, 'voice')?.textContent ?? '1';
          const k = `${staff}:${p.step}${p.octave}`;
          const inEffect = state.has(k) ? state.get(k)! : keyAlterFor(p.step, writtenKey);
          const tiedFrom = kids(el, 'tie').some((t) => t.getAttribute('type') === 'stop');
          const prev = lastPitchByVoice.get(`${staff}:${voice}`);
          const continuation = tiedFrom && prev && prev.step === p.step && prev.octave === p.octave && prev.alter === p.alter;
          kid(el, 'accidental')?.remove();
          if (!continuation && inEffect !== p.alter) {
            const acc = doc.createElement('accidental');
            acc.textContent = ACC_NAMES[p.alter] ?? 'natural';
            const ref = kids(el).find((c) => AFTER_ACCIDENTAL.includes(c.tagName));
            el.insertBefore(acc, ref ?? null);
          }
          state.set(k, p.alter);
          lastPitchByVoice.set(`${staff}:${voice}`, p);
        }
      }
    }
  }
}

/** Update the displayed metronome mark and <sound tempo> to the leader's tempo. */
export function setDocumentTempo(doc: Document, bpm: number) {
  let metronomeDone = false;
  for (const s of Array.from(doc.getElementsByTagName('sound'))) {
    if (s.hasAttribute('tempo')) s.setAttribute('tempo', String(bpm));
  }
  for (const met of Array.from(doc.getElementsByTagName('metronome'))) {
    if (metronomeDone) break;
    const unit = kid(met, 'beat-unit')?.textContent;
    const pm = kid(met, 'per-minute');
    if (pm && unit === 'quarter' && !kid(met, 'beat-unit-dot')) pm.textContent = String(Math.round(bpm));
    metronomeDone = true;
  }
}

/** Opening key area of each distinct key in the source, for the transpose UI. */
export function keyAreas(measures: { keyFifths: number; label: string }[]): { fifths: number; measureLabel: string }[] {
  const out: { fifths: number; measureLabel: string }[] = [];
  for (const m of measures) if (!out.length || out[out.length - 1].fifths !== m.keyFifths) out.push({ fifths: m.keyFifths, measureLabel: m.label });
  return out;
}
