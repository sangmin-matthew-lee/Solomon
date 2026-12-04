import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { parseDoc, serialize } from './ops';
import { chordAt, chordLabel, chordMidis, parseChord, setChordAt } from './harmony';
import { prepareRenderXml } from '../render/prepare';

const XML = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
</measure></part></score-partwise>`;

describe('chord symbols', () => {
  it('parses common symbols', () => {
    expect(parseChord('Am7/G')).toMatchObject({ root: { step: 'A', alter: 0 }, kind: 'minor-seventh', bass: { step: 'G', alter: 0 } });
    expect(parseChord('Bbmaj7')).toMatchObject({ root: { step: 'B', alter: -1 }, kind: 'major-seventh' });
    expect(parseChord('F#')).toMatchObject({ root: { step: 'F', alter: 1 }, kind: 'major' });
    expect(parseChord('Csus4')?.kind).toBe('suspended-fourth');
    expect(parseChord('hello')).toBeNull();
    expect(chordLabel(parseChord('Ebm7/Db')!)).toBe('E♭m7/D♭');
    expect(chordMidis(parseChord('C')!)).toEqual([36, 60, 64, 67]);
    expect(chordMidis(parseChord('G7sus4')!)).toEqual([43, 67, 72, 74, 77]);
    expect(chordMidis(parseChord('Cadd9')!)).toEqual([36, 60, 64, 67, 74]);
    expect(chordMidis({ root: { step: 'C', alter: 0 }, bass: null, kind: 'none', text: 'N.C.' })).toEqual([]);
    expect(chordMidis({ root: { step: 'C', alter: 0 }, bass: null, kind: 'dominant-13th', text: '' })).toHaveLength(7);
  });

  it('writes, reads, transposes and removes a chord at a note', () => {
    const { renderXml, score } = parseMusicXml(XML);
    const doc = parseDoc(renderXml);
    const d = score.notes[1].id;
    setChordAt(doc, d, 'G7');
    expect(chordAt(doc, d)).toBe('G7');
    const s2 = parseMusicXml(serialize(doc)).score;
    expect(s2.harmonies).toHaveLength(1);
    expect(s2.harmonies[0].onset).toBe(s2.ticksPerQuarter);
    expect(s2.warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
    const up = prepareRenderXml(serialize(doc), s2, { tempo: 100, transpose: { targetFifths: 2, direction: 'up' } });
    expect(up).toMatch(/<root-step>A<\/root-step>/);
    setChordAt(doc, d, '');
    expect(parseMusicXml(serialize(doc)).score.harmonies).toHaveLength(0);
  });
});
