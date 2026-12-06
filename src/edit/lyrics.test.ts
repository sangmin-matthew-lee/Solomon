import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { hasFixture, loadFixture } from '../test/fixture';
import { locate, parseDoc, serialize } from './ops';
import { chordHead, copyLyrics, fixSyllabic, getLyric, lyricDrift, shiftLyrics, sungNotes, versesIn, writeLyric } from './lyrics';

describe.skipIf(!hasFixture)('lyrics on the fixture', () => {
  const setup = () => {
    const { renderXml } = parseMusicXml(loadFixture());
    const doc = parseDoc(renderXml);
    return { doc, score: () => parseMusicXml(serialize(doc)).score };
  };

  it('edits a syllable, adds hyphens and a second verse', () => {
    const { doc, score } = setup();
    const ids = sungNotes(score(), doc, 'P1', 1);
    writeLyric(locate(doc, ids[0]).note, 1, { text: '하', hyphenAfter: true, extend: false });
    writeLyric(locate(doc, ids[1]).note, 1, { text: '나', hyphenAfter: false, extend: false });
    fixSyllabic(doc, ids, 1);
    expect(serialize(doc)).toMatch(/<syllabic>begin<\/syllabic><text>하<\/text>/);
    expect(serialize(doc)).toMatch(/<syllabic>end<\/syllabic><text>나<\/text>/);
    writeLyric(locate(doc, ids[0]).note, 2, { text: '둘', hyphenAfter: false, extend: false });
    expect(versesIn(doc)).toEqual([1, 2]);
    expect(score().notes.find((n) => n.id === ids[0])!.lyrics).toEqual(['하', '둘']);
  });

  it('copies Soprano lyrics to Alto in order and reports rhythm mismatches', () => {
    const { doc, score } = setup();
    const s0 = score();
    const alto = sungNotes(s0, doc, 'P2', 1);
    for (const id of alto) writeLyric(locate(doc, id).note, 1, null); // clear alto
    const { mismatched } = copyLyrics(doc, score(), { partId: 'P1', staff: 1 }, [{ partId: 'P2', staff: 1 }], 1, null);
    const after = sungNotes(score(), doc, 'P2', 1).map((id) => getLyric(locate(doc, id).note, 1)?.text).filter(Boolean);
    const sop = sungNotes(score(), doc, 'P1', 1).map((id) => getLyric(locate(doc, id).note, 1)?.text).filter(Boolean);
    expect(after.slice(0, 20)).toEqual(sop.slice(0, 20));
    expect(Array.isArray(mismatched)).toBe(true);
  });
});

describe.skipIf(!hasFixture)('re-aligning drifted lyrics on the fixture', () => {
  const setup = () => {
    const { renderXml } = parseMusicXml(loadFixture());
    const doc = parseDoc(renderXml);
    return { doc, score: () => parseMusicXml(serialize(doc)).score };
  };
  const line = (s: ReturnType<typeof parseMusicXml>['score'], part: string, from: number, to: number) =>
    s.notes
      .filter((n) => n.partId === part && n.measure >= from && n.measure <= to && n.lyrics[0])
      .map((n) => n.lyrics[0])
      .join('');
  const m = (s: ReturnType<typeof parseMusicXml>['score'], label: string) => s.measures.findIndex((x) => x.label === label);

  it('finds where Alto, Tenor and Bass slid away from Soprano', () => {
    const { score } = setup();
    const s = score();
    const d = lyricDrift(s);
    expect(d.reference).toEqual({ partId: 'P1', staff: 1 });
    const alto = d.staves.find((x) => x.partId === 'P2')!;
    expect(alto.measures).toContain(m(s, '28'));
    expect(alto.measures.filter((x) => x >= m(s, '20') && x < m(s, '26'))).toEqual([]);
    const tenor = d.staves.find((x) => x.partId === 'P3')!;
    expect(tenor.measures.some((x) => x <= m(s, '24') && x >= m(s, '14'))).toBe(true);
  });

  it('shifting Alto from its extra m26 syllable re-aligns it with Soprano; shifting back undoes it', () => {
    const { doc, score } = setup();
    const s0 = score();
    const extra = s0.notes.find((n) => n.partId === 'P2' && n.measure === m(s0, '26') && n.lyrics[0] === '우')!;
    const r = shiftLyrics(doc, s0, extra.id, 1, 'later');
    expect(r.dropped).toBeNull();
    const s1 = score();
    expect(line(s1, 'P2', m(s1, '28'), m(s1, '35'))).toBe(line(s1, 'P1', m(s1, '28'), m(s1, '35')));
    shiftLyrics(doc, s1, extra.id, 1, 'earlier');
    expect(line(score(), 'P2', m(s0, '24'), m(s0, '40'))).toBe(line(s0, 'P2', m(s0, '24'), m(s0, '40')));
  });

  it('copies by beat position over a range', () => {
    const { doc, score } = setup();
    const s0 = score();
    copyLyrics(doc, s0, { partId: 'P1', staff: 1 }, [{ partId: 'P3', staff: 1 }], 1, { from: m(s0, '28'), to: m(s0, '35') }, true);
    const s1 = score();
    expect(line(s1, 'P3', m(s1, '28'), m(s1, '35'))).toBe(line(s1, 'P1', m(s1, '28'), m(s1, '35')));
    // outside the range untouched
    expect(line(s1, 'P3', m(s1, '10'), m(s1, '13'))).toBe(line(s0, 'P3', m(s0, '10'), m(s0, '13')));
  });
});

describe('chordHead', () => {
  it('maps an upper chord tone to the chord\'s first written note, which carries the lyric', () => {
    const doc = parseDoc(`<score-partwise><part id="P1"><measure number="1">
      <note id="a"><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><lyric number="1"><text>시</text></lyric></note>
      <note id="b"><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration></note>
      <note id="c"><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration></note>
      <note id="d"><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration></note>
    </measure></part></score-partwise>`);
    const head = (id: string) => chordHead(locate(doc, id).note).getAttribute('id');
    expect(head('c')).toBe('a');
    expect(head('b')).toBe('a');
    expect(head('a')).toBe('a');
    expect(head('d')).toBe('d');
    expect(getLyric(chordHead(locate(doc, 'c').note), 1)?.text).toBe('시');
  });
});
