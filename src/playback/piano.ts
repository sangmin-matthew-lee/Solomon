import { LAYERS, Sampler } from 'smplr';

// Splendid Grand Piano — public domain samples by AKAI, hosted by smpldsnds (via smplr).
const BASE_URL = 'https://smpldsnds.github.io/sfzinstruments-splendid-grand-piano/samples';
const LAYER = 'MP';
const MIN_MIDI = 28;
const MAX_MIDI = 100;
const MIN_SPACING = 3; // semitones between loaded samples; smplr pitch-shifts in between

let buffersPromise: Promise<Record<number, AudioBuffer>> | null = null;

function format(): 'ogg' | 'm4a' {
  const a = document.createElement('audio');
  return a.canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'm4a';
}

/** Fetch and decode the piano samples once; every voice shares the same buffers. */
export function loadPianoBuffers(ctx: BaseAudioContext, onProgress?: (done: number, total: number) => void) {
  if (buffersPromise) return buffersPromise;
  const layer = LAYERS.find((l) => l.name === LAYER)!;
  const picks: [number, string][] = [];
  for (const [midi, name] of layer.samples as [number, string][]) {
    if (midi < MIN_MIDI || midi > MAX_MIDI) continue;
    if (picks.length && midi - picks[picks.length - 1][0] < MIN_SPACING) continue;
    picks.push([midi, name]);
  }
  const ext = format();
  let done = 0;
  buffersPromise = Promise.all(
    picks.map(async ([midi, name]) => {
      const res = await fetch(`${BASE_URL}/${encodeURIComponent(name)}.${ext}`);
      if (!res.ok) throw new Error(`sample ${name}: ${res.status}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      onProgress?.(++done, picks.length);
      return [midi, buf] as const;
    }),
  )
    .then((entries) => Object.fromEntries(entries) as Record<number, AudioBuffer>)
    .catch((e) => {
      buffersPromise = null;
      throw e;
    });
  return buffersPromise;
}

export type VoiceInstrument = ReturnType<typeof Sampler>;

export async function createVoiceInstrument(ctx: AudioContext, destination: AudioNode, buffers: Record<number, AudioBuffer>) {
  const s = Sampler(ctx, { buffers, destination, decayTime: 0.3 });
  await s.ready;
  return s;
}
