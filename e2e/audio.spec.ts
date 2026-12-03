import { test, expect } from '@playwright/test';

// Regression: smplr's generic Sampler with pre-decoded buffers was silent. Needs network (sample CDN).
test('piano instrument produces sound through its own gain node', async ({ page }) => {
  await page.goto('/login');
  const out = await page.evaluate(async () => {
    const { createVoiceInstrument } = await import('/src/playback/instruments.ts');
    const ctx = new AudioContext();
    await ctx.resume();
    const res: number[] = [];
    for (let i = 0; i < 2; i++) {
      const an = ctx.createAnalyser();
      an.connect(ctx.destination);
      const inst = await createVoiceInstrument(ctx, an);
      inst.start({ note: 52 + i * 7, velocity: 90, time: ctx.currentTime + 0.02, duration: 1 });
      await new Promise((r) => setTimeout(r, 300));
      const d = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(d);
      res.push(Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length));
    }
    return res;
  });
  console.log('rms per voice', out);
  for (const r of out) expect(r).toBeGreaterThan(0.005);
});

test('choir instrument sounds, sustains long notes, and is about as loud as the piano', async ({ page }) => {
  await page.goto('/login');
  const out = await page.evaluate(async () => {
    const { createVoiceInstrument } = await import('/src/playback/instruments.ts');
    const ctx = new AudioContext();
    await ctx.resume();
    const rms = (an: AnalyserNode) => {
      const d = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(d);
      return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
    };
    const level = async (sound: 'piano' | 'choir', waitMs: number, duration: number) => {
      const an = ctx.createAnalyser();
      an.connect(ctx.destination);
      const inst = await createVoiceInstrument(ctx, an, sound);
      inst.start({ note: 64, velocity: 90, time: ctx.currentTime + 0.02, duration });
      await new Promise((r) => setTimeout(r, waitMs));
      const r = rms(an);
      inst.stop();
      return r;
    };
    return { piano: await level('piano', 300, 1), choir: await level('choir', 300, 1), choirLate: await level('choir', 4200, 6) };
  });
  console.log('rms', out);
  expect(out.choir).toBeGreaterThan(0.005);
  expect(out.choirLate).toBeGreaterThan(0.005); // still sounding after the 3.16 s sample ends
  expect(out.choir / out.piano).toBeGreaterThan(0.4);
  expect(out.choir / out.piano).toBeLessThan(2.5);
});
