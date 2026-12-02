import { test, expect } from '@playwright/test';

// Regression: smplr's generic Sampler with pre-decoded buffers was silent. Needs network (sample CDN).
test('piano instrument produces sound through its own gain node', async ({ page }) => {
  await page.goto('/login');
  const out = await page.evaluate(async () => {
    const { createVoiceInstrument } = await import('/src/playback/piano.ts');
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
