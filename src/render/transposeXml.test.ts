import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { hasFixture, loadFixture } from '../test/fixture';
import { prepareRenderXml } from './prepare';
import { keyAreaInterval } from './transposeXml';
import { intervalBetweenKeys, transposePitch } from '../model/pitch';

describe('pitch math', () => {
  it('transposes A major down a major second to G major', () => {
    const iv = intervalBetweenKeys(3, 1, 'down');
    expect(iv).toEqual({ fifths: -2, semitones: -2 });
    expect(transposePitch({ step: 'C', alter: 1, octave: 5 }, iv)).toEqual({ step: 'B', alter: 0, octave: 4 });
    expect(transposePitch({ step: 'C', alter: 0, octave: 4 }, iv)).toEqual({ step: 'B', alter: -1, octave: 3 });
  });
  it('re-spells awkward later key areas (A→A♭: C area becomes B, not C♭)', () => {
    const s = { targetFifths: -4, direction: 'down' as const };
    expect(keyAreaInterval(3, 3, s).fifths).toBe(-7);
    const later = keyAreaInterval(3, 0, s);
    expect(0 + later.fifths).toBe(5); // B major
    expect(later.semitones).toBe(-1);
    expect(transposePitch({ step: 'C', alter: 0, octave: 4 }, later)).toEqual({ step: 'B', alter: 0, octave: 3 });
  });
  it('goes up when asked', () => {
    expect(intervalBetweenKeys(3, 1, 'up').semitones).toBe(10);
  });
});

describe.skipIf(!hasFixture)('fixture transposition -M2', () => {
  const { score, renderXml } = parseMusicXml(loadFixture());
  const out = prepareRenderXml(renderXml, score, { tempo: 90, transpose: { targetFifths: 1, direction: 'down' } });
  const doc = new DOMParser().parseFromString(out, 'application/xml');
  const orig = new DOMParser().parseFromString(renderXml, 'application/xml');

  it('gives G major, then B♭ major from m53', () => {
    const fifths = [...new Set(Array.from(doc.getElementsByTagName('fifths')).map((f) => f.textContent))];
    expect(fifths).toEqual(['1', '-2']);
  });

  it('shifts every note by -2 semitones', () => {
    const midi = (n: Element) => {
      const p = n.getElementsByTagName('pitch')[0];
      if (!p) return null;
      const st: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
      return (Number(p.getElementsByTagName('octave')[0].textContent) + 1) * 12 + st[p.getElementsByTagName('step')[0].textContent!] + Number(p.getElementsByTagName('alter')[0]?.textContent ?? 0);
    };
    const a = Array.from(orig.getElementsByTagName('note'));
    const b = Array.from(doc.getElementsByTagName('note'));
    expect(b.length).toBe(a.length);
    a.forEach((n, i) => {
      const x = midi(n);
      if (x !== null) expect(midi(b[i])).toBe(x - 2);
      expect(b[i].getAttribute('id')).toBe(n.getAttribute('id'));
    });
  });
});
