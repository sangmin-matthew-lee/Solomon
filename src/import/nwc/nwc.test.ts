import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../parseMusicXml';
import { nwctxtToMusicXml } from './nwc2musicxml';
import { NwcError, readNwc } from './nwcFile';
import { playOrder } from '../../playback/form';

const DIR = path.resolve(__dirname, '../../../fixtures/nwc2musicxml');
const files = fs.readdirSync(DIR);
const norm = (s: string) => s.replace(/\s+/g, '').replace(/\.(nwctxt|nwc|xml)$/, '');
const pairs = files
  .filter((f) => /\.(nwctxt|nwc)$/.test(f))
  .map((src) => {
    const n = norm(src);
    const xml = files.find((x) => x.endsWith('.xml') && (norm(x) === n || `Test${norm(x)}` === n));
    return { src, xml };
  })
  .filter((p): p is { src: string; xml: string } => !!p.xml);

/** Semantic fingerprint: what Solomon actually uses (pitches, rhythm, lyrics, form). */
function fingerprint(xml: string) {
  const s = parseMusicXml(xml).score;
  const q = s.ticksPerQuarter;
  return {
    parts: s.parts.length,
    measures: s.measures.map((m) => `${m.length / q}${m.repeatStart ? 'S' : ''}${m.repeatEnd ? 'E' : ''}${m.endings.join(',')}`),
    notes: s.notes.map((n) => `${s.parts.findIndex((p) => p.id === n.partId)}|${n.measure}|${(n.onset - s.measures[n.measure].startTick) / q}|${n.duration / q}|${n.midi}|${n.lyrics.join('/')}`).sort(),
  };
}

async function convert(file: string) {
  const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, file)));
  return nwctxtToMusicXml((await readNwc(bytes)).text);
}

describe('nwc2musicxml port matches the original converter output', () => {
  it('found test pairs', () => expect(pairs.length).toBeGreaterThan(10));
  for (const { src, xml } of pairs) {
    it(src, async () => {
      const ours = fingerprint(await convert(src));
      const theirs = fingerprint(fs.readFileSync(path.join(DIR, xml), 'utf8'));
      expect(ours.parts).toBe(theirs.parts);
      expect(ours.measures).toEqual(theirs.measures);
      expect(ours.notes).toEqual(theirs.notes);
    });
  }
});

describe('NWC container', () => {
  it('reads a 2.75 .nwc (zlib) file', async () => {
    const { text, convertedFrom } = await readNwc(new Uint8Array(fs.readFileSync(path.join(DIR, 'v275.nwc'))));
    expect(text.startsWith('!NoteWorthyComposer(2.75')).toBe(true);
    expect(convertedFrom).toBeNull();
  });
  it('rejects a file that is not NWC', async () => {
    await expect(readNwc(new TextEncoder().encode('hello'))).rejects.toBeInstanceOf(NwcError);
  });
  // every .nwc a developer keeps in fixtures/private/ (gitignored) must convert with readable lyrics
  const privateDir = path.resolve(__dirname, '../../../fixtures/private');
  const privateFiles = fs.existsSync(privateDir) ? fs.readdirSync(privateDir).filter((f) => /\.nwc$/i.test(f)) : [];
  for (const f of privateFiles) {
    it(`converts private ${f}`, async () => {
      const { text, convertedFrom } = await readNwc(new Uint8Array(fs.readFileSync(path.join(privateDir, f))));
      const s = parseMusicXml(nwctxtToMusicXml(text)).score;
      const lyrics = s.notes.flatMap((n) => n.lyrics).join('');
      expect(s.notes.length).toBeGreaterThan(0);
      expect(lyrics).not.toContain('�');
      // Korean syllables misread as Western letters (이 → ÀÌ, 하 → ÇÏ)
      if (/[가-힣]/.test(lyrics)) expect(lyrics).not.toMatch(/[À-ÿ]/);
      if (f === 'geu-sarang.nwc') {
        expect(convertedFrom).toBe('2.05');
        expect(s.parts.length).toBeGreaterThanOrEqual(4);
        expect(lyrics).toMatch(/[가-힣]/);
      }
    });
  }
});

describe('Korean NWCTXT', () => {
  const txt = `!NoteWorthyComposer(2.75)
|SongInfo|Title:"주 사랑"|Author:"작곡가"
|AddStaff|Name:"Sop"|Label:"소프라노"
|StaffProperties|EndingBar:Section Close|Visible:Y
|Lyric1|Text:"사-랑 해"
|Clef|Type:Treble
|Key|Signature:Bb
|TimeSig|Signature:3/4
|Note|Dur:4th|Pos:0
|Note|Dur:4th|Pos:1
|Note|Dur:4th|Pos:-1
|Bar
!NoteWorthyComposer-End
`;
  it('keeps Hangul lyrics, title and part name', () => {
    const s = parseMusicXml(nwctxtToMusicXml(txt)).score;
    expect(s.title).toBe('주 사랑');
    expect(s.parts[0].name).toBe('소프라노');
    expect(s.notes.map((n) => n.lyrics[0])).toEqual(['사', '랑', '해']);
    expect(s.measures[0].keyFifths).toBe(-1);
    expect(s.notes.map((n) => n.pitch!.step)).toEqual(['B', 'C', 'A']);
  });
  it('decodes EUC-KR when UTF-8 fails', async () => {
    // "!NoteWorthyComposer(2.75)\n" + |Lyric1|Text:"가"  with 가 = B0 A1 in EUC-KR
    const head = new TextEncoder().encode('!NoteWorthyComposer(2.75)\n|Lyric1|Text:"');
    const bytes = new Uint8Array([...head, 0xb0, 0xa1, 0x22, 0x0a]);
    expect((await readNwc(bytes)).text).toContain('가');
  });
});

describe('repeat count', () => {
  const song = (close: string) => `!NoteWorthyComposer(2.75)
|AddStaff|Name:"Sop"
|Clef|Type:Treble
|TimeSig|Signature:4/4
|Note|Dur:Whole|Pos:0
|Bar|Style:MasterRepeatOpen
|Note|Dur:Whole|Pos:1
|Bar
|Ending|Endings:1
|Note|Dur:Whole|Pos:2
|Bar|${close}
|Ending|Endings:2
|Note|Dur:Whole|Pos:3
|Bar
!NoteWorthyComposer-End
`;
  const order = (close: string) => {
    const xml = nwctxtToMusicXml(song(close));
    const s = parseMusicXml(xml).score;
    return { xml, order: playOrder(s.measures) };
  };
  it('a master repeat close saying "1" (old binary files) still repeats, without "Play 1 times"', () => {
    const r = order('Style:MasterRepeatClose|Repeat:1');
    expect(r.order.slice(0, 5)).toEqual([0, 1, 2, 1, 3]);
    expect(r.xml).not.toContain('Play 1 times');
  });
  it('honours a local repeat count of 1 (plays once, as NoteWorthy does)', () => {
    expect(order('Style:LocalRepeatClose|Repeat:1').order.slice(0, 3)).toEqual([0, 1, 2]);
  });
  it('keeps an explicit count of 3', () => {
    const xml = nwctxtToMusicXml(`!NoteWorthyComposer(2.75)
|AddStaff|Name:"Sop"
|Clef|Type:Treble
|TimeSig|Signature:4/4
|Bar|Style:LocalRepeatOpen
|Note|Dur:Whole|Pos:1
|Bar|Style:LocalRepeatClose|Repeat:3
|Note|Dur:Whole|Pos:3
|Bar
!NoteWorthyComposer-End
`);
    expect(playOrder(parseMusicXml(xml).score.measures).slice(0, 4)).toEqual([0, 0, 0, 1]);
  });
});
