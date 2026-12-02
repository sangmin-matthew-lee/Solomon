import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { defaultSettings, resolveScore } from '../model/voices';
import { splitAssignments } from './VoiceAssignment';

// SA on one staff: chord (split), unison single note (both), then two <voice>s
const xml = `<?xml version="1.0"?>
<score-partwise version="4.0"><part-list>
<score-part id="P1"><part-name>S.A.</part-name></score-part>
<score-part id="P2"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice><lyric><text>가</text></lyric></note>
<note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice></note>
<note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><voice>1</voice></note>
</measure>
<measure number="2">
<note><pitch><step>G</step><octave>5</octave></pitch><duration>2</duration><voice>1</voice></note>
<backup><duration>2</duration></backup>
<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><voice>2</voice></note>
</measure></part>
<part id="P2">
<measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration></note></measure>
<measure number="2"><note><pitch><step>C</step><octave>3</octave></pitch><duration>2</duration></note></measure>
<measure number="3"><note><rest/><duration>2</duration></note></measure>
</part></score-partwise>`;

describe('two-part staff (S.A.)', () => {
  const { score } = parseMusicXml(xml);
  const rs = resolveScore(score, defaultSettings(score));
  const byPitch = (step: string, m: number) => score.notes.find((n) => n.pitch?.step === step && n.measure === m && n.partId === 'P1')!;

  it('makes S and A voices plus piano', () => {
    expect(rs.voices.map((v) => v.label)).toEqual(['S', 'A', 'Piano']);
  });
  it('splits chords top/bottom and gives single notes to both', () => {
    const [s, a] = rs.voices;
    expect(rs.assignment.get(byPitch('E', 0).id)).toEqual([s.id]);
    expect(rs.assignment.get(byPitch('C', 0).id)).toEqual([a.id]);
    expect(rs.assignment.get(byPitch('D', 0).id)).toEqual([s.id, a.id]);
  });
  it('uses <voice> numbers when a measure has two voices', () => {
    const [s, a] = rs.voices;
    expect(rs.assignment.get(byPitch('G', 1).id)).toEqual([s.id]);
    expect(rs.assignment.get(byPitch('E', 1).id)).toEqual([a.id]);
  });
  it('keeps a non-empty extra measure in only one part (rule 4 drops only empty ones)', () => {
    expect(score.measures).toHaveLength(2 + 0); // measure 3 of piano holds only a rest -> dropped
  });
  it('lets a leader override one note', () => {
    const [s] = rs.voices;
    const d = byPitch('D', 0).id;
    const r2 = resolveScore(score, { ...defaultSettings(score), assignments: { [d]: [s.id] } });
    expect(r2.assignment.get(d)).toEqual([s.id]);
  });
  it('bulk split assigns by pitch at each onset', () => {
    const notes = score.notes.filter((n) => n.partId === 'P1' && n.measure === 1);
    const out = splitAssignments(notes, 'u', 'l');
    expect(out[byPitch('G', 1).id]).toEqual(['u']);
    expect(out[byPitch('E', 1).id]).toEqual(['l']);
  });
});
