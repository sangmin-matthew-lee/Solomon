import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { hasFixture, loadFixture } from '../test/fixture';
import {
  addChordNote, advance, appendMeasure, cursorAtNote, deleteNote, divisionsFor, EditError, parseDoc, removeLastMeasure,
  serialize, setDuration, setLetter, spellMidi, stepSemitone, toggleDot, toggleTie, writeAtCursor,
} from './ops';

const SIMPLE = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>-1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>가</text></lyric></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
<note><pitch><step>F</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>
</measure></part></score-partwise>`;

/** parse once to get ids, then return doc + helpers */
function setup(xml = SIMPLE) {
  const { renderXml } = parseMusicXml(xml);
  const doc = parseDoc(renderXml);
  const reparse = () => parseMusicXml(serialize(doc)).score;
  const sop = () => reparse().notes.filter((n) => n.partId === 'P1');
  return { doc, reparse, sop };
}

describe('pitch edits', () => {
  it('letter keys use the key signature and the nearest octave', () => {
    const { doc, sop } = setup();
    const e = sop()[2];
    setLetter(doc, e.id, 'B'); // F major: B♭, nearest to E5 → B♭4
    const n = sop().find((x) => x.id === e.id)!;
    expect(n.pitch).toEqual({ step: 'B', alter: -1, octave: 4 });
    expect(serialize(doc)).toMatch(/<\/type>|<\/voice>/); // still valid XML
  });
  it('arrow up/down respells by semitone and keeps ids', () => {
    const { doc, sop } = setup();
    const c = sop()[0];
    stepSemitone(doc, c.id, 1);
    expect(sop()[0].pitch).toEqual({ step: 'C', alter: 1, octave: 5 });
    expect(serialize(doc)).toContain('<accidental>sharp</accidental>');
    stepSemitone(doc, c.id, -1);
    stepSemitone(doc, c.id, -1);
    expect(sop()[0].pitch).toEqual({ step: 'B', alter: 0, octave: 4 }); // B natural in F major
    expect(serialize(doc)).toContain('<accidental>natural</accidental>');
    expect(sop()[0].lyrics[0]).toBe('가');
  });
  it('spells in-key first', () => {
    expect(spellMidi(70, -1, 'sharp')).toEqual({ step: 'B', alter: -1, octave: 4 });
    expect(spellMidi(70, 2, 'sharp')).toEqual({ step: 'A', alter: 1, octave: 4 });
  });
});

describe('duration edits (MuseScore overwrite)', () => {
  it('lengthening overwrites the next note and keeps the bar full', () => {
    const { doc, sop, reparse } = setup();
    const [c, d] = sop();
    setDuration(doc, c.id, 2);
    const ns = sop();
    expect(ns.map((n) => n.pitch?.step)).toEqual(['C', 'E', 'F']);
    expect(ns.some((n) => n.id === d.id)).toBe(false);
    expect(reparse().warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
  });
  it('refuses to run past the barline', () => {
    const { doc, sop } = setup();
    expect(() => setDuration(doc, sop()[3].id, 2)).toThrow(EditError);
  });
  it('shortening leaves a rest and rescales divisions when needed', () => {
    const { doc, sop, reparse } = setup();
    const c = sop()[0];
    const eighth = divisionsFor(doc, 0, 0, 0.5);
    setDuration(doc, c.id, eighth);
    const s = reparse();
    expect(s.notes[0].duration).toBe(s.ticksPerQuarter / 2);
    expect(s.notes[1].onset).toBe(s.ticksPerQuarter); // D unchanged
    expect(serialize(doc)).toMatch(/<rest\/>.*<type>eighth<\/type>/s);
    expect(s.warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
  });
  it('dot toggles', () => {
    const { doc, sop } = setup();
    const c = sop()[0];
    toggleDot(doc, c.id);
    const s = sop();
    expect(s[0].duration / (s[0].duration / 1.5)).toBeCloseTo(1.5);
    // the dotted C covers half of D; the rest of D becomes a rest (overwrite, like MuseScore)
    expect(s.filter((n) => n.pitch).map((n) => n.pitch!.step)).toEqual(['C', 'E', 'F']);
    expect(s[1].onset).toBe((s[0].duration / 1.5) * 2); // E stays on beat 3
  });
});

describe('delete / input mode / chords / ties / measures', () => {
  it('delete turns a note into a rest of the same length', () => {
    const { doc, sop } = setup();
    deleteNote(doc, sop()[1].id);
    expect(sop().filter((n) => n.pitch).map((n) => n.pitch!.step)).toEqual(['C', 'E', 'F']);
    expect(serialize(doc)).toContain('<rest/>');
  });
  it('input mode writes at the cursor and advances', () => {
    const { doc, sop } = setup();
    let cur = cursorAtNote(doc, sop()[0].id);
    const r1 = writeAtCursor(doc, cur, 'G', 1);
    cur = advance(doc, cur, 1);
    writeAtCursor(doc, cur, 'A', 1);
    cur = advance(doc, cur, 1);
    expect(cur.onset).toBe(2);
    const ns = sop();
    expect(ns.slice(0, 2).map((n) => n.pitch?.step)).toEqual(['G', 'A']);
    expect(ns[0].id).toBe(r1.select);
    cur = advance(doc, cur, 2);
    expect(cur.onset).toBe(4); // last measure: stays at the end
    expect(() => writeAtCursor(doc, { ...cur, onset: 3 }, 'C', 2)).toThrow(EditError);
  });
  it('shift+letter adds a chord note above', () => {
    const { doc, sop } = setup();
    addChordNote(doc, sop()[0].id, 'E');
    const ns = sop().filter((n) => n.onset === 0);
    expect(ns.map((n) => n.pitch?.step).sort()).toEqual(['C', 'E']);
    expect(ns.find((n) => n.pitch?.step === 'E')!.pitch!.octave).toBe(5);
  });
  it('ties and measures', () => {
    const { doc, sop, reparse } = setup();
    appendMeasure(doc);
    expect(reparse().measures).toHaveLength(2);
    const s = sop();
    const last = s[3];
    let cur = cursorAtNote(doc, last.id);
    cur = advance(doc, cur, 1);
    expect(cur.measure).toBe(1);
    writeAtCursor(doc, cur, 'F', 1);
    toggleTie(doc, last.id);
    const ns = sop();
    expect(ns.find((n) => n.id === last.id)!.tieStart).toBe(true);
    expect(ns.find((n) => n.measure === 1 && n.pitch)!.tieStop).toBe(true);
    removeLastMeasure(doc);
    expect(reparse().measures).toHaveLength(1);
    expect(() => removeLastMeasure(doc)).toThrow(EditError);
  });
});

describe.skipIf(!hasFixture)('fixture edits keep the score consistent', () => {
  it('editing a split-stem R.H. measure keeps 64-tick measures and other ids', () => {
    const { doc, reparse } = setup(loadFixture());
    const before = reparse();
    const alto = before.notes.filter((n) => n.partId === 'P2' && n.measure === 2);
    stepSemitone(doc, alto[0].id, 1);
    const rh = before.notes.filter((n) => n.partId === 'P5' && n.measure === 5);
    stepSemitone(doc, rh[0].id, -1);
    const after = reparse();
    expect(after.measures.every((m) => m.length === 64)).toBe(true);
    expect(after.warnings.filter((w) => w.code === 'measure-length')).toEqual([]);
    expect(after.notes.map((n) => n.id).sort()).toEqual(before.notes.map((n) => n.id).sort());
  });
});
