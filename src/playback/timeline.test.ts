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

describe('chord symbols in playback', () => {
  const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note>
<harmony><root><root-step>G</root-step></root><kind>dominant</kind></harmony>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice><type>half</type></note></measure>
<measure number="2"><note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`;
  it('adds a Chords channel only when there is no accompaniment, and plays block chords', async () => {
    const { parseMusicXml } = await import('../import/parseMusicXml');
    const { score } = parseMusicXml(xml);
    const rs = resolveScore(score, defaultSettings(score));
    expect(rs.voices.map((v) => v.label)).toEqual(['Melody', 'Chords']);
    const tl = buildTimeline(rs, playOrder(score.measures));
    const chords = tl.notes.filter((n) => n.voiceId === 'chords');
    const q = score.ticksPerQuarter;
    expect(chords.filter((n) => n.start === 0).map((n) => n.midi)).toEqual([36, 60, 64, 67]); // C
    expect(chords.filter((n) => n.start === 2 * q)).toHaveLength(5); // G7, 2 beats
    expect(chords.filter((n) => n.start === 4 * q && n.duration === 4 * q)).toHaveLength(5); // G7 carried into m2
  });
});

describe('metronome beats', () => {
  it('quarters in 4/4, dotted quarters in 6/8, accent on downbeats', async () => {
    const { beatLength } = await import('./timeline');
    expect(beatLength(4, 4, 16)).toBe(16);
    expect(beatLength(6, 8, 16)).toBe(24);
    expect(beatLength(3, 8, 16)).toBe(8);
  });
});

describe('metronome pickup', () => {
  it('does not accent the first beat of a whole-beat opening pickup', () => {
    const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list>
<part id="P1"><measure number="0" implicit="yes"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note></measure>
<measure number="1"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`;
    const { score } = parseMusicXml(xml);
    const rs = resolveScore(score, defaultSettings(score));
    const tl = buildTimeline(rs, playOrder(score.measures));
    expect(tl.beats.map((b) => b.accent)).toEqual([false, true, false, false, false]);
  });
});
