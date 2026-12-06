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

  await member.getByRole('button', { name: /음정 보기|Pitch view/ }).click();
  await expect(member.locator('canvas.pitch-lane')).toBeVisible();
  await expect(member.locator('.score-host')).toBeHidden();

  await member.getByRole('button', { name: /재생|Play/ }).first().click();
  // the steady tone is judged note by note
  await expect(member.locator('.sing-hud .judgment')).toBeVisible({ timeout: 30000 });
  await expect(member.locator('.sing-hud strong').first()).toHaveText(/^\d+$/);

  await member.getByRole('button', { name: /악보 보기|Score view/ }).click();
  await expect(member.locator('.score-host')).toBeVisible();
  await member.getByRole('button', { name: /^닫기$|^Close$/ }).click();
  await expect(member.locator('.sing-along')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();

  await deleteCurrentScore(page);
});
