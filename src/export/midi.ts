// Standard MIDI File (type 1) from the playback timeline: one track per voice (S/A/T/B/Piano…).
import type { ResolvedScore } from '../model/types';
import { playOrder } from '../playback/form';
import { buildTimeline } from '../playback/timeline';

const PPQ = 480;

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const text = (s: string) => Array.from(new TextEncoder().encode(s));

function track(events: { tick: number; data: number[] }[]): number[] {
  events.sort((a, b) => a.tick - b.tick);
  const body: number[] = [];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  body.push(0, 0xff, 0x2f, 0); // end of track
  return [...text('MTrk'), ...u32(body.length), ...body];
}

export function exportMidi(rs: ResolvedScore, bpm: number, semitones: number): Uint8Array {
  const { score } = rs;
  const tl = buildTimeline(rs, playOrder(score.measures));
  const scale = PPQ / score.ticksPerQuarter;
  const toTick = (t: number) => Math.round(t * scale);

  const first = score.measures[0];
  const conductor = [
    { tick: 0, data: [0xff, 0x03, ...vlq(text(score.title).length), ...text(score.title)] },
    { tick: 0, data: [0xff, 0x51, 0x03, ...u32(Math.round(60_000_000 / bpm)).slice(1)] },
    { tick: 0, data: [0xff, 0x58, 0x04, first?.beats ?? 4, Math.log2(first?.beatType ?? 4), 24, 8] },
  ];
  const tracks = [track(conductor)];
  rs.voices.forEach((v, i) => {
    const ch = (i < 9 ? i : i + 1) % 16; // skip channel 10 (drums)
    const name = text(v.label);
    const ev: { tick: number; data: number[] }[] = [
      { tick: 0, data: [0xff, 0x03, ...vlq(name.length), ...name] },
      { tick: 0, data: [0xc0 | ch, 0] }, // acoustic grand piano
    ];
    for (const n of tl.notes) {
      if (n.voiceId !== v.id) continue;
      const key = Math.max(0, Math.min(127, n.midi + semitones));
      const on = toTick(n.start);
      const off = Math.max(on + 1, toTick(n.start + n.duration));
      ev.push({ tick: off, data: [0x80 | ch, key, 0] }, { tick: on, data: [0x90 | ch, key, 80] });
    }
    tracks.push(track(ev));
  });
  const header = [...text('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)];
  return new Uint8Array([...header, ...tracks.flat()]);
}
