import { expect, test } from '@playwright/test';
import { deleteCurrentScore, login, NWC_FIXTURE, uploadFile, waitForScore } from './helpers';

// The sandboxed headless browser cannot open a real (or Chrome-faked) microphone, so the
// member page gets a 392 Hz (G4) tone as its mic stream; everything after getUserMedia is real.
function fakeMic() {
  navigator.mediaDevices.getUserMedia = async () => {
    const ac = new AudioContext();
    const o = ac.createOscillator();
    o.frequency.value = 392;
    const d = ac.createMediaStreamDestination();
    o.connect(d);
    o.start();
    await ac.resume();
    return d.stream;
  };
}

test('sing along: consent text, mic, pitch lane, judgments, back to the score', async ({ page, browser }) => {
  await login(page);
  await uploadFile(page, NWC_FIXTURE);
  await page.getByRole('button', { name: /^게시$|^Publish$/ }).click();
  await expect(page.getByText(/게시됨|Published/).first()).toBeVisible();
  const shareUrl = await page.locator('.copy-link input').inputValue();

  const ctx = await browser.newContext();
  const member = await ctx.newPage();
  await member.addInitScript(fakeMic);
  const errors: string[] = [];
  member.on('pageerror', (e) => errors.push(e.message));
  await member.goto(shareUrl);
  await waitForScore(member);

  await member.getByRole('button', { name: /따라 부르기|Sing along/ }).click();
  await expect(member.getByText(/이 기기 안에서만 분석|analysed only on this device/)).toBeVisible();
  await expect(member.getByText(/이어폰|headphones/i)).toBeVisible();

  await member.getByRole('button', { name: /마이크 켜기|Turn on mic/ }).click();
  await expect(member.getByRole('button', { name: /마이크 끄기|Turn off mic/ })).toBeVisible({ timeout: 15000 });

  // pitch view = full-screen stage with HUD, lane and karaoke lines
  await member.locator('.sing-controls').getByRole('button', { name: /음정 보기|Pitch view/ }).click();
  const stage = member.locator('.sing-stage');
  await expect(stage).toBeVisible();
  await expect(stage.locator('canvas.pitch-lane')).toBeVisible();
  await expect(stage.locator('.karaoke-line')).toHaveCount(2);
  await expect(stage.locator('.k-syl').first()).not.toBeEmpty();
  await stage.getByRole('button', { name: /재생|Play/ }).click();
  // the steady tone is judged note by note; score has 2 decimals
  await expect(stage.locator('.stage-current')).toHaveText(/PERFECT|GREAT|GOOD|NORMAL|BAD/, { timeout: 30000 });
  await expect(stage.locator('.stage-score-value')).toHaveText(/^\d+\.\d\d$/);
  await expect(stage.locator('.stage-row .lit')).toHaveCount(1);

  // back 1 / back 3 measures without leaving the stage (paused, so the playhead stays put)
  const measureNo = async () => Number((await member.locator('.measure-no').textContent())!.match(/\d+/)![0]);
  await expect.poll(measureNo, { timeout: 30000 }).toBeGreaterThanOrEqual(5);
  await stage.getByRole('button', { name: /일시정지|Pause/ }).click();
  const at = await measureNo();
  await stage.getByRole('button', { name: /1마디 앞으로|Back 1 measure/ }).click();
  await expect.poll(measureNo).toBe(at - 1);
  await stage.getByRole('button', { name: /3마디 앞으로|Back 3 measure/ }).click();
  await expect.poll(measureNo).toBe(at - 4);

  // going back while playing starts a fresh run: the measures sung before the jump are not
  // judged again as silence (regression: they all came out BAD right after the jump)
  await stage.getByRole('button', { name: /재생|Play/ }).click();
  await expect.poll(measureNo, { timeout: 30000 }).toBeGreaterThanOrEqual(at - 1);
  await stage.getByRole('button', { name: /3마디 앞으로|Back 3 measure/ }).click();
  await member.waitForTimeout(300);
  await expect(stage.locator('.stage-current')).toHaveText('—');
  await expect(stage.locator('.stage-current')).toHaveText(/PERFECT|GREAT|GOOD|NORMAL|BAD/, { timeout: 30000 });
  await stage.getByRole('button', { name: /일시정지|Pause/ }).click();

  // Esc back to the score: the slim top bar keeps the score visible while the page scrolls
  await member.keyboard.press('Escape');
  await expect(stage).toHaveCount(0);
  await expect(member.locator('.score-host')).toBeVisible();
  await member.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(member.locator('.sing-topbar')).toBeInViewport();
  await expect(member.locator('.sing-topbar strong').first()).toHaveText(/^\d+\.\d\d$/);
  await member.evaluate(() => window.scrollTo(0, 0));
  await member.getByRole('button', { name: /^닫기$|^Close$/ }).click();
  await expect(member.locator('.sing-along')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();

  await deleteCurrentScore(page);
});
