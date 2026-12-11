// Synthetic sung tones for tests: sines analysed exactly like the mic worklet does.
import { detectPitch, FRAME_SIZE, HOP_SIZE, hzToMidi } from './pitch';
import type { Frame } from './scoring';

const SR = 48000;

/** Sine (optionally with vibrato) analysed like the worklet does: FRAME_SIZE windows every HOP_SIZE. */
export function sungFrames(hz: number, ms: number, opts: { startMs?: number; amp?: number; vibratoCents?: number; vibratoHz?: number } = {}): Frame[] {
  const { startMs = 0, amp = 0.3, vibratoCents = 0, vibratoHz = 5.5 } = opts;
  const n = Math.round((ms / 1000) * SR);
  const buf = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const f = hz * 2 ** ((vibratoCents * Math.sin((2 * Math.PI * vibratoHz * i) / SR)) / 1200);
    phase += (2 * Math.PI * f) / SR;
    buf[i] = amp * Math.sin(phase);
  }
  const frames: Frame[] = [];
  for (let at = 0; at + FRAME_SIZE <= n; at += HOP_SIZE) {
    const r = detectPitch(buf.subarray(at, at + FRAME_SIZE), SR);
    frames.push({ ms: startMs + ((at + FRAME_SIZE / 2) / SR) * 1000, midi: r.freq ? hzToMidi(r.freq) : 0, clarity: r.clarity, rms: r.rms });
  }
  return frames;
}

