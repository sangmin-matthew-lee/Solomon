// Data for the one-octave result keyboard: which octaves were sung on each key (C … B).
import { octaveOf } from './notes';

/** For each pitch class 0 (C) … 11 (B): the octaves sung there, lowest first. */
export function octaveLayers(midis: Iterable<number>): number[][] {
  const layers: Set<number>[] = Array.from({ length: 12 }, () => new Set<number>());
  for (const m of midis) layers[((m % 12) + 12) % 12].add(octaveOf(m));
  return layers.map((s) => [...s].sort((a, b) => a - b));
}

/** Octaves present in the layers, lowest first. */
export const octavesIn = (layers: number[][]) => [...new Set(layers.flat())].sort((a, b) => a - b);

/** Okabe–Ito colour-blind-safe colours per octave (layers are also labelled with the octave number). */
export const OCTAVE_COLORS: Record<number, string> = {
  0: '#999999',
  1: '#E69F00',
  2: '#56B4E9',
  3: '#009E73',
  4: '#F0E442',
  5: '#0072B2',
  6: '#D55E00',
  7: '#CC79A7',
};
export const octaveColor = (o: number) => OCTAVE_COLORS[o] ?? '#999999';
