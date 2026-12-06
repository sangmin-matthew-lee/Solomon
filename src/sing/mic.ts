// Microphone input for Sing Along. Nothing is recorded, stored or sent anywhere: samples go
// straight into pitch detection and are dropped.
import workletUrl from './pitch.worklet.ts?worker&url';
import { detectPitch, FRAME_SIZE } from './pitch';

export type MicErrorCode = 'denied' | 'no-mic' | 'insecure' | 'unsupported' | 'unknown';

export class MicError extends Error {
  readonly code: MicErrorCode;
  constructor(code: MicErrorCode) {
    super(code);
    this.code = code;
  }
}

export interface MicFrame {
  /** AudioContext time of the analysed window's centre */
  time: number;
  freq: number;
  clarity: number;
  rms: number;
}

export interface Mic {
  close(): void;
}

type AudioSession = { type: string };
const session = () => (navigator as { audioSession?: AudioSession }).audioSession;
const loaded = new WeakSet<BaseAudioContext>();

/**
 * Open the mic on the playback AudioContext, so mic frames and the music share one clock.
 * Browser voice processing is off: echo cancellation, noise suppression and auto gain all
 * bend the pitch or the level that detection relies on.
 */
export async function openMic(ctx: AudioContext, onFrame: (f: MicFrame) => void): Promise<Mic> {
  // resume now, while still inside the tap that started the mic: after the permission prompt
  // the browser no longer treats it as a user gesture and resume() would wait forever
  if (ctx.state !== 'running') void ctx.resume();
  if (!window.isSecureContext) throw new MicError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported');
  const s = session();
  // iOS: recording needs 'play-and-record' (music keeps playing; may route to the earpiece without headphones)
  if (s) s.type = 'play-and-record';
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    if (s) s.type = 'playback';
    const name = (e as { name?: string }).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') throw new MicError('no-mic');
    throw new MicError('unknown');
  }
  const source = ctx.createMediaStreamSource(stream);
  // nodes must reach the destination to be processed everywhere; a zero gain keeps them silent
  const sink = ctx.createGain();
  sink.gain.value = 0;
  sink.connect(ctx.destination);

  let node: AudioNode;
  let poll: ReturnType<typeof setInterval> | null = null;
  try {
    if (!loaded.has(ctx)) {
      await ctx.audioWorklet.addModule(workletUrl);
      loaded.add(ctx);
    }
    const w = new AudioWorkletNode(ctx, 'solomon-pitch', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    w.port.onmessage = (e: MessageEvent<MicFrame>) => onFrame(e.data);
    node = w;
  } catch (e) {
    // fallback: poll an analyser on the main thread with the same detector
    console.warn('pitch worklet unavailable, using analyser', e);
    const an = ctx.createAnalyser();
    an.fftSize = FRAME_SIZE;
    const buf = new Float32Array(FRAME_SIZE);
    poll = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const r = detectPitch(buf, ctx.sampleRate);
      onFrame({ time: ctx.currentTime - FRAME_SIZE / 2 / ctx.sampleRate, ...r });
    }, 20);
    node = an;
  }
  source.connect(node);
  node.connect(sink);

  return {
    close() {
      if (poll) clearInterval(poll);
      if (node instanceof AudioWorkletNode) node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      sink.disconnect();
      for (const t of stream.getTracks()) t.stop();
      if (s) s.type = 'playback';
    },
  };
}
