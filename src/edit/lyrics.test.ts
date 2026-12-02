import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { hasFixture, loadFixture } from '../test/fixture';
import { locate, parseDoc, serialize } from './ops';
import { copyLyrics, fixSyllabic, getLyric, sungNotes, versesIn, writeLyric } from './lyrics';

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
