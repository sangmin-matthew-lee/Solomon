// Latency calibration: the member sings "ta" on each of a few beeps; the delay between each
// beep and the first voiced frame after it is mic + output latency (+ reaction, which is what
// we want to cancel too). Pure part here; the beeps are played by the UI.
import { isVoiced, type Frame } from './scoring';

export const CALIBRATION_BEEPS = 4;
export const CALIBRATION_GAP_S = 0.8;
export const MAX_LATENCY_MS = 500;

/**
 * `beepMs` and the frames are on the same clock (AudioContext time × 1000). Returns the median
 * delay in ms, or null when fewer than half the beeps got an answer.
 */
export function estimateLatency(beepMs: number[], frames: Frame[]): number | null {
  const delays: number[] = [];
  for (const b of beepMs) {
    const hit = frames.find((f) => f.ms >= b && f.ms < b + MAX_LATENCY_MS + 100 && isVoiced(f));
    if (hit) delays.push(hit.ms - b);
  }
  if (delays.length < Math.ceil(beepMs.length / 2)) return null;
  delays.sort((a, b) => a - b);
  const m = delays.length >> 1;
  const med = delays.length % 2 ? delays[m] : (delays[m - 1] + delays[m]) / 2;
  return Math.round(Math.min(MAX_LATENCY_MS, Math.max(0, med)));
}
