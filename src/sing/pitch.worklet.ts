// AudioWorklet: runs pitch detection on the mic signal off the main thread. Posts one reading
// per hop (~21 ms) with the AudioContext time of the analysed window's centre.
import { detectPitch, FRAME_SIZE, HOP_SIZE } from './pitch';

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class PitchProcessor extends AudioWorkletProcessor {
  private buf = new Float32Array(FRAME_SIZE);
  private filled = 0;
  private sinceHop = 0;

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    outputs[0]?.forEach((ch) => ch.fill(0));
    const input = inputs[0]?.[0];
    if (!input) return true;
    const n = input.length;
    // slide the window: drop the oldest n samples, append the new block
    this.buf.copyWithin(0, n);
    this.buf.set(input, FRAME_SIZE - n);
    this.filled = Math.min(FRAME_SIZE, this.filled + n);
    this.sinceHop += n;
    if (this.filled === FRAME_SIZE && this.sinceHop >= HOP_SIZE) {
      this.sinceHop = 0;
      const r = detectPitch(this.buf, sampleRate);
      // the window ends at the end of this block
      const time = currentTime + n / sampleRate - FRAME_SIZE / 2 / sampleRate;
      this.port.postMessage({ time, freq: r.freq, clarity: r.clarity, rms: r.rms });
    }
    return true;
  }
}

registerProcessor('solomon-pitch', PitchProcessor);
