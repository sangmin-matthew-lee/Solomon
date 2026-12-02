import { describe, expect, it } from 'vitest';
import { parseMusicXml } from './parseMusicXml';
import { hasFixture, loadFixture } from '../test/fixture';

describe.skipIf(!hasFixture)('fixture: 그 사랑 내 생명', () => {
  const { score, renderXml } = parseMusicXml(loadFixture());

  it('has 71 measures of 64 ticks each, total 284 beats', () => {
    expect(score.ticksPerQuarter).toBe(16);
    expect(score.measures).toHaveLength(71);
    for (const m of score.measures) expect(m.length).toBe(64);
    const total = score.measures.reduce((s, m) => s + m.length, 0);
    expect(total / score.ticksPerQuarter).toBe(284);
  });

  it('has no measure-length warnings after the split-stem fix', () => {
    expect(score.warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
  });

  it('drops the extra empty Sop measure 72', () => {
    expect(score.warnings.some((w) => w.code === 'trailing-empty-measure')).toBe(true);
    expect((renderXml.match(/<measure /g) ?? []).length).toBe(71 * 6);
  });

  it('reads tempo, key and parts', () => {
    expect(score.sourceTempo).toBe(90);
    expect(score.measures[0].keyFifths).toBe(3);
    expect(score.measures[52].keyFifths).toBe(0);
    expect(score.parts.map((p) => p.name)).toEqual(['Sop', 'Alt', 'Ten', 'Bas.', 'R.H.', 'L.H.']);
    expect(score.parts.map((p) => p.role)).toEqual(['vocal', 'vocal', 'vocal', 'vocal', 'accomp', 'accomp']);
  });

  it('keeps Korean lyrics', () => {
    for (const p of score.parts.slice(0, 4)) {
      const syl = score.notes.filter((n) => n.partId === p.id && n.lyrics[0]);
      expect(syl.length).toBeGreaterThan(230);
      expect(syl.some((n) => /[가-힣]/.test(n.lyrics[0]))).toBe(true);
    }
  });

  it('gives every note an id present in the render XML', () => {
    expect(new Set(score.notes.map((n) => n.id)).size).toBe(score.notes.length);
    expect(renderXml).toContain(`id="${score.notes[0].id}"`);
  });

  it('starts split-stem chord notes together and lets long notes sound on (R.H. m6)', () => {
    const rh = score.parts[4].id;
    const m6 = score.notes.filter((n) => n.partId === rh && n.measure === 5);
    const start = score.measures[5].startTick;
    const b3 = m6.find((n) => n.pitch?.step === 'B' && n.pitch.octave === 3)!;
    expect(b3.onset - start).toBe(40);
    const e3 = m6.filter((n) => n.pitch?.step === 'E' && n.pitch.octave === 3)[2];
    expect(e3.onset - start).toBe(32);
    expect(e3.duration).toBe(16);
  });
});
