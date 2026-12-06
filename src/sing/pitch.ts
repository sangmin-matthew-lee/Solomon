// Pitch detection for Sing Along: McLeod Pitch Method via `pitchy` (MIT). Used by the audio
// worklet, the AnalyserNode fallback and the tests, so all three detect the same way.
import { PitchDetector } from 'pitchy';

/** Samples per analysis frame: ~43 ms at 48 kHz, enough periods for 80 Hz. Hop = half. */
export const FRAME_SIZE = 2048;
export const HOP_SIZE = 1024;

export interface PitchReading {
  /** Hz, 0 when no pitch was found */
  freq: number;
  /** 0..1, how periodic the frame is */
  clarity: number;
  /** root mean square amplitude, 0..1 */
  rms: number;
}

const detectors = new Map<number, PitchDetector<Float32Array>>();

export function detectPitch(samples: Float32Array, sampleRate: number): PitchReading {
  let d = detectors.get(samples.length);
  if (!d) {
    d = PitchDetector.forFloat32Array(samples.length);
    // report everything; Sing Along filters by clarity and volume itself (scoring.ts)
    d.minVolumeAbsolute = 0;
    d.clarityThreshold = 0.5;
    detectors.set(samples.length, d);
  }
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  const [freq, clarity] = d.findPitch(samples, sampleRate);
  return { freq: Number.isFinite(freq) && freq > 0 ? freq : 0, clarity: Number.isFinite(clarity) ? clarity : 0, rms };
}

export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
