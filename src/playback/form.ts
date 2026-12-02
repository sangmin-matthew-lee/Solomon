import type { Measure } from '../model/types';

/**
 * Unroll repeats, voltas, D.C./D.S., To Coda and Fine into the order measures are played.
 * After a D.C./D.S. jump, repeats are not taken again and only the last volta is played.
 */
export function playOrder(measures: Measure[]): number[] {
  const n = measures.length;
  const seq: number[] = [];
  // last volta number of each contiguous volta group, for the after-jump pass
  const lastEnding = new Array<number>(n).fill(0);
  for (let i = 0; i < n; ) {
    if (!measures[i].endings.length) {
      i++;
      continue;
    }
    let j = i;
    let max = 0;
    while (j < n && measures[j].endings.length) max = Math.max(max, ...measures[j++].endings);
    for (let k = i; k < j; k++) lastEnding[k] = max;
    i = j;
  }

  let i = 0;
  let repeatStart = 0;
  let pass = 1;
  let jumped = false;
  let guard = 0;
  while (i < n && guard++ < n * 20) {
    const m = measures[i];
    if (m.repeatStart && !jumped && pass === 1) repeatStart = i;
    const playThis = !m.endings.length || (jumped ? m.endings.includes(lastEnding[i]) : m.endings.includes(pass));
    if (!playThis) {
      i++;
      continue;
    }
    seq.push(i);
    if (jumped && m.fine) break;
    if (jumped && m.toCoda) {
      const coda = measures.findIndex((x, k) => k > i && x.coda);
      if (coda >= 0) {
        i = coda;
        continue;
      }
    }
    if (m.repeatEnd && !jumped) {
      if (pass < m.repeatTimes) {
        pass++;
        i = repeatStart;
        continue;
      }
      pass = 1;
      repeatStart = i + 1;
    }
    if ((m.daCapo || m.dalSegno) && !jumped) {
      jumped = true;
      pass = 1;
      const segno = measures.findIndex((x) => x.segno);
      i = m.daCapo || segno < 0 ? 0 : segno;
      continue;
    }
    i++;
  }
  return seq;
}

/**
 * The part of the play order a loop over written measures [from, to] covers: the first
 * contiguous run of play-order entries inside the range, so every repeat pass inside it plays.
 */
export function loopSlice(order: number[], from: number, to: number): { start: number; end: number } | null {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const start = order.findIndex((m) => m >= lo && m <= hi);
  if (start < 0) return null;
  let end = start;
  while (end + 1 < order.length && order[end + 1] >= lo && order[end + 1] <= hi) end++;
  return { start, end };
}
