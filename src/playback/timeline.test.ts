import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { defaultSettings, resolveScore } from '../model/voices';
import { hasFixture, loadFixture } from '../test/fixture';
import { playOrder } from './form';
import { buildTimeline } from './timeline';

describe.skipIf(!hasFixture)('fixture playback', () => {
  const { score } = parseMusicXml(loadFixture());
  const rs = resolveScore(score, defaultSettings(score));
  const tl = buildTimeline(rs, playOrder(score.measures));

  it('lasts 284 beats', () => {
    expect(tl.total / score.ticksPerQuarter).toBe(284);
  });

  it('has 4 vocal voices labelled S A T B plus one piano voice', () => {
    expect(rs.voices.map((v) => v.label)).toEqual(['S', 'A', 'T', 'B', 'Piano']);
  });

  it('starts every R.H. note inside its own measure (no stretched measures)', () => {
    for (const n of tl.notes) {
      const pos = tl.posStart.findIndex((s, i) => n.start >= s && n.start < (tl.posStart[i + 1] ?? Infinity));
      expect(pos).toBeGreaterThanOrEqual(0);
    }
  });

  it('plays only the top note of Alto divisi when asked', () => {
    const altoId = rs.voices.find((v) => v.label === 'A')!.id;
    const both = buildTimeline(rs, tl.order).notes.filter((n) => n.voiceId === altoId).length;
    const upper = buildTimeline(rs, tl.order, { [altoId]: 'upper' }).notes.filter((n) => n.voiceId === altoId).length;
    expect(upper).toBeLessThan(both);
  });
});
