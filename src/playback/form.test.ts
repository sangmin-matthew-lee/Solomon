import { describe, expect, it } from 'vitest';
import type { Measure } from '../model/types';
import { loopSlice, playOrder } from './form';

const m = (i: number, f: Partial<Measure> = {}): Measure => ({
  index: i, label: String(i + 1), startTick: i * 4, length: 4, beats: 4, beatType: 4, keyFifths: 0,
  repeatStart: false, repeatEnd: false, repeatTimes: 2, endings: [], segno: false, coda: false,
  toCoda: false, fine: false, daCapo: false, dalSegno: false, ...f,
});

describe('playOrder', () => {
  it('plays straight through without marks', () => {
    expect(playOrder([m(0), m(1), m(2)])).toEqual([0, 1, 2]);
  });
  it('repeats a section with first and second endings', () => {
    const ms = [m(0), m(1, { repeatStart: true }), m(2), m(3, { endings: [1], repeatEnd: true }), m(4, { endings: [2] }), m(5)];
    expect(playOrder(ms)).toEqual([0, 1, 2, 3, 1, 2, 4, 5]);
  });
  it('takes a later repeat after a first/second-ending section', () => {
    const ms = [m(0), m(1, { endings: [1], repeatEnd: true }), m(2, { endings: [2] }), m(3, { repeatStart: true }), m(4, { repeatEnd: true })];
    expect(playOrder(ms)).toEqual([0, 1, 0, 2, 3, 4, 3, 4]);
  });
  it('takes a later bare :| after endings, back to the end of the volta group', () => {
    const ms = [m(0), m(1, { endings: [1], repeatEnd: true }), m(2, { endings: [2] }), m(3), m(4, { repeatEnd: true }), m(5)];
    expect(playOrder(ms)).toEqual([0, 1, 0, 2, 3, 4, 3, 4, 5]);
  });
  it('repeats from the start when there is no forward repeat', () => {
    expect(playOrder([m(0), m(1, { repeatEnd: true }), m(2)])).toEqual([0, 1, 0, 1, 2]);
  });
  it('handles D.C. al Fine without re-taking repeats', () => {
    const ms = [m(0), m(1, { fine: true, repeatEnd: true }), m(2), m(3, { daCapo: true })];
    expect(playOrder(ms)).toEqual([0, 1, 0, 1, 2, 3, 0, 1]);
  });
  it('handles D.S. al Coda', () => {
    const ms = [m(0), m(1, { segno: true }), m(2, { toCoda: true }), m(3, { dalSegno: true }), m(4, { coda: true })];
    expect(playOrder(ms)).toEqual([0, 1, 2, 3, 1, 2, 4]);
  });
});

describe('loopSlice', () => {
  it('covers every pass of a repeat inside the range', () => {
    const order = [0, 1, 2, 3, 1, 2, 4, 5];
    expect(loopSlice(order, 1, 4)).toEqual({ start: 1, end: 6 });
    expect(loopSlice(order, 4, 1)).toEqual({ start: 1, end: 6 });
  });
});
