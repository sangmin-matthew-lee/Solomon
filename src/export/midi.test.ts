import { describe, expect, it } from 'vitest';
import { parseMusicXml } from '../import/parseMusicXml';
import { defaultSettings, resolveScore } from '../model/voices';
import { hasFixture, loadFixture } from '../test/fixture';
import { exportMidi } from './midi';

/** minimal SMF reader for the test: note-ons per track, end tick */
function read(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer);
  expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
  const ntracks = dv.getUint16(10);
  let p = 14;
  const tracks: { notes: number; end: number; name: string }[] = [];
  for (let t = 0; t < ntracks; t++) {
    const len = dv.getUint32(p + 4);
    let q = p + 8;
    const end = q + len;
    let tick = 0;
    let notes = 0;
    let name = '';
    let status = 0;
    while (q < end) {
      let d = 0;
      let b;
      do {
        b = bytes[q++];
        d = (d << 7) | (b & 0x7f);
      } while (b & 0x80);
      tick += d;
      status = bytes[q] & 0x80 ? bytes[q++] : status;
      if (status === 0xff) {
        const type = bytes[q++];
        const l = bytes[q++];
        if (type === 0x03) name = new TextDecoder().decode(bytes.slice(q, q + l));
        q += l;
      } else if ((status & 0xf0) === 0xc0) q += 1;
      else {
        if ((status & 0xf0) === 0x90 && bytes[q + 1] > 0) notes++;
        q += 2;
      }
    }
    tracks.push({ notes, end: tick, name });
    p = end;
  }
  return tracks;
}

describe.skipIf(!hasFixture)('MIDI export', () => {
  it('has one track per voice and lasts 284 beats', () => {
    const { score } = parseMusicXml(loadFixture());
    const rs = resolveScore(score, defaultSettings(score));
    const tracks = read(exportMidi(rs, 90, -2));
    expect(tracks.map((t) => t.name)).toEqual([score.title, 'S', 'A', 'T', 'B', 'Piano']);
    for (const t of tracks.slice(1)) expect(t.notes).toBeGreaterThan(100);
    expect(Math.max(...tracks.map((t) => t.end)) / 480).toBeCloseTo(284, 0);
  });
});
