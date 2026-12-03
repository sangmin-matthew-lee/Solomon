import { SampleLoader, Soundfont, SplendidGrandPiano } from 'smplr';

// Splendid Grand Piano: public domain samples by AKAI, hosted by smpldsnds (via smplr).
export const VELOCITY = 90;
const MIN_MIDI = 28;
const MAX_MIDI = 100;
const SPACING = 3; // load every 3rd semitone; smplr pitch-shifts the nearest loaded sample

const NOTES = Array.from({ length: Math.floor((MAX_MIDI - MIN_MIDI) / SPACING) + 1 }, (_, i) => MIN_MIDI + i * SPACING);

export type VoiceSound = 'piano' | 'choir';

/** What the engine needs from an instrument. */
export interface VoiceInstrument {
  start(e: { note: number; velocity: number; time: number; duration: number }): (time?: number) => void;
  stop(): void;
}

const loaders = new WeakMap<BaseAudioContext, { loader: SampleLoader; warm: Promise<void> | null }>();

/**
 * One SplendidGrandPiano per voice so each voice has its own output (GainNode), all sharing
 * one SampleLoader so samples are fetched and decoded once.
 *
 * (smplr's generic `Sampler` with pre-decoded buffers was silent: it loaded the buffers but
 * started no voices, so we use the piano preset instead.)
 */
async function createPiano(ctx: AudioContext, destination: AudioNode): Promise<VoiceInstrument> {
  let shared = loaders.get(ctx);
  if (!shared) {
    shared = { loader: SampleLoader(ctx), warm: null };
    loaders.set(ctx, shared);
  }
  const make = () =>
    SplendidGrandPiano(ctx, {
      destination,
      loader: shared.loader,
      notesToLoad: { notes: NOTES, velocityRange: [VELOCITY, VELOCITY] },
    });
  const wrap = (p: ReturnType<typeof make>): VoiceInstrument => ({ start: (e) => p.start(e), stop: () => p.stop() });
  if (!shared.warm) {
    // first instrument fills the loader cache; the others reuse it instead of re-fetching
    const first = make();
    shared.warm = first.ready.then(
      () => undefined,
      (e) => {
        shared.warm = null;
        throw e;
      },
    );
    await shared.warm;
    return wrap(first);
  }
  await shared.warm;
  const inst = make();
  await inst.ready;
  return wrap(inst);
}

// Choir "aah": General MIDI soundfont samples (FluidR3_GM, MIT licence) from the MIDI.js
// soundfont CDN that smplr uses. Samples are 3.16 s long with an even sustain; notes longer than
// that loop the steady middle part. No loop points are published for this instrument, so we
// pass our own (seconds × 44.1 kHz, per note name) as a data: URL.
const CHOIR_LOOP: [number, number] = [Math.round(0.8 * 44100), Math.round(2.9 * 44100)];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const loopJson: Record<string, [number, number]> = {};
for (let midi = 21; midi <= 108; midi++) loopJson[`${FLATS[midi % 12]}${Math.floor(midi / 12) - 1}`] = CHOIR_LOOP;
const LOOP_URL = `data:application/json,${encodeURIComponent(JSON.stringify(loopJson))}`;
const LOOP_AFTER_S = 2.6;
const CHOIR_GAIN = 6;

async function createChoir(ctx: AudioContext, destination: AudioNode): Promise<VoiceInstrument> {
  const sf = Soundfont(ctx, {
    instrument: 'choir_aahs',
    kit: 'FluidR3_GM',
    destination,
    loadLoopData: true,
    loopDataUrl: LOOP_URL,
    extraGain: CHOIR_GAIN,
  });
  await sf.ready;
  return {
    start: ({ note, velocity, time, duration }) =>
      sf.start({ note, velocity, time, duration, loop: duration > LOOP_AFTER_S, ampRelease: 0.12 }),
    stop: () => sf.stop(),
  };
}

/**
 * Instrument for one mixer voice, playing into its own destination (the voice's GainNode).
 * Sample data is fetched and decoded once per AudioContext (smplr caches requests).
 */
export async function createVoiceInstrument(ctx: AudioContext, destination: AudioNode, sound: VoiceSound = 'piano'): Promise<VoiceInstrument> {
  return sound === 'choir' ? createChoir(ctx, destination) : createPiano(ctx, destination);
}
