import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { defaultSettings, resolveScore } from '../model/voices';
import { advance, cursorAtNote, parseDoc, serialize, writeAtCursor } from './ops';
import { newSongXml } from './newSong';

describe('new song', () => {
  it('SATB: four vocal staves labelled S A T B, empty measures in the chosen meter', () => {
    const { score } = parseMusicXml(newSongXml({ title: '새 노래', composer: '', voicing: 'satb', fifths: -2, beats: 3, beatType: 4, measures: 8, tempo: 72 }));
    const rs = resolveScore(score, defaultSettings(score));
    expect(rs.voices.map((v) => v.label)).toEqual(['S', 'A', 'T', 'B']);
    expect(score.measures).toHaveLength(8);
    expect(score.measures.every((m) => m.length === 3 * score.ticksPerQuarter)).toBe(true);
    expect(score.sourceTempo).toBe(72);
    expect(score.title).toBe('새 노래');
    expect(score.warnings).toEqual([]);
  });
  it('melody: one vocal part; notes can be entered at once', () => {
    const { score, renderXml } = parseMusicXml(newSongXml({ title: 'x', composer: '', voicing: 'melody', fifths: 0, beats: 4, beatType: 4, measures: 2, tempo: 100 }));
    expect(resolveScore(score, defaultSettings(score)).voices.map((v) => v.kind)).toEqual(['vocal']);
    const doc = parseDoc(renderXml);
    const restId = doc.getElementsByTagName('note')[0].getAttribute('id')!;
    let cur = cursorAtNote(doc, restId);
    for (const step of ['C', 'D', 'E', 'F'] as const) {
      writeAtCursor(doc, cur, step, 4);
      cur = advance(doc, cur, 4);
    }
    const s2 = parseMusicXml(serialize(doc)).score;
    expect(s2.notes.map((n) => n.pitch!.step)).toEqual(['C', 'D', 'E', 'F']);
    expect(s2.warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
    expect(cur.measure).toBe(1);
  });
});
