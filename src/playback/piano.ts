import { SampleLoader, SplendidGrandPiano } from 'smplr';

// Splendid Grand Piano: public domain samples by AKAI, hosted by smpldsnds (via smplr).
export const VELOCITY = 90;
const MIN_MIDI = 28;
const MAX_MIDI = 100;
const SPACING = 3; // load every 3rd semitone; smplr pitch-shifts the nearest loaded sample

const NOTES = Array.from({ length: Math.floor((MAX_MIDI - MIN_MIDI) / SPACING) + 1 }, (_, i) => MIN_MIDI + i * SPACING);

export type VoiceInstrument = ReturnType<typeof SplendidGrandPiano>;

const loaders = new WeakMap<BaseAudioContext, { loader: SampleLoader; warm: Promise<void> | null }>();

/**
 * One SplendidGrandPiano per voice so each voice has its own output (GainNode), all sharing
 * one SampleLoader so samples are fetched and decoded once.
 *
 * (smplr's generic `Sampler` with pre-decoded buffers was silent: it loaded the buffers but
 * started no voices, so we use the piano preset instead.)
 */
export async function createVoiceInstrument(ctx: AudioContext, destination: AudioNode): Promise<VoiceInstrument> {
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
  if (!shared.warm) {
    // first instrument fills the loader cache; the others reuse it instead of re-fetching
    const first = make();
    shared.warm = first.ready.catch((e) => {
      shared.warm = null;
      throw e;
    });
    await shared.warm;
    return first;
  }
  await shared.warm;
  const inst = make();
  await inst.ready;
  return inst;
}
