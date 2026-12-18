import { expect, test } from '@playwright/test';
import { login } from './helpers';

// The sandboxed browser cannot open a real microphone, so the page gets a generated tone as its
// mic stream; window.__setTone(hz) changes its pitch. Everything after getUserMedia is real.
function fakeMic() {
  navigator.mediaDevices.getUserMedia = async () => {
    const ac = new AudioContext();
    const o = ac.createOscillator();
    o.frequency.value = 392; // G4
    (window as unknown as { __setTone: (hz: number) => void }).__setTone = (hz) => o.frequency.setValueAtTime(hz, ac.currentTime);
    const d = ac.createMediaStreamDestination();
    o.connect(d);
    o.start();
    await ac.resume();
    return d.stream;
  };
}

test('pitch practice from the team page: single note pass, octave message, scale round summary', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page);
  const teamUrl = await page.locator('.copy-link input').first().inputValue();

  const ctx = await browser.newContext();
  const m = await ctx.newPage();
  await m.addInitScript(fakeMic);
  const errors: string[] = [];
  m.on('pageerror', (e) => errors.push(e.message));
  await m.goto(teamUrl);

  // one click from the song list
  await m.getByRole('link', { name: /음정 연습|Pitch practice/ }).click();
  await expect(m).toHaveURL(/\/practice\?from=/);
  await expect(m.getByText(/이 기기 안에서만 분석|analysed only on this device/)).toBeVisible();
  await expect(m.getByText(/이어폰|headphones/i)).toBeVisible();

  // Alto preset starts on G4, shown with its octave and on a staff
  await m.getByRole('button', { name: 'A', exact: true }).click();
  await expect(m.locator('.target-name strong')).toHaveText('G4');
  await expect(m.locator('.note-staff svg')).toBeVisible();
  await m.getByRole('button', { name: /마이크 켜기|Turn on mic/ }).click();
  await expect(m.getByRole('button', { name: /마이크 끄기|Turn off mic/ })).toBeVisible({ timeout: 15000 });

  // a steady G4 passes after holding about a second
  await expect(m.locator('.live-pitch .heard')).toContainText('G4');
  await expect(m.locator('.live-pitch .level')).toContainText(/아주 정확|Excellent/);
  await expect(m.locator('.passed')).toContainText(/통과|Passed/, { timeout: 10000 });

  // the octave is ignored until "exact octave" is on: G3 counts as G4 and passes
  await m.evaluate(() => (window as unknown as { __setTone: (hz: number) => void }).__setTone(196));
  await m.getByRole('button', { name: /다시 하기|Again/ }).click();
  await expect(m.locator('.live-pitch .heard')).toContainText('G4');
  await expect(m.locator('.live-pitch .octave-note')).toHaveCount(0);
  await expect(m.locator('.passed')).toContainText(/통과|Passed/, { timeout: 10000 });
  // with "exact octave" the real octave shows and it does not pass
  await m.getByLabel(/옥타브까지 정확히|Exact octave/).check();
  await expect(m.locator('.live-pitch .heard')).toContainText('G3');
  await expect(m.locator('.live-pitch .octave-note')).toContainText(/1옥타브 다름|1 octave\(s\) off/);
  await m.waitForTimeout(1500);
  await expect(m.locator('.passed')).toHaveCount(0);
  await m.getByLabel(/옥타브까지 정확히|Exact octave/).uncheck();

  // scale: a fast round with the tone on 도 (G4); the summary names the most-off degree
  await m.evaluate(() => (window as unknown as { __setTone: (hz: number) => void }).__setTone(392));
  await m.getByRole('tab', { name: /5음 스케일|5-note scale/ }).click();
  await expect(m.locator('.scale-notes li')).toHaveCount(9);
  await expect(m.locator('.scale-notes .solfege').first()).toHaveText('도');
  await m.locator('.scale-settings input[type=range]').first().fill('140');
  await m.getByRole('button', { name: /시작|Start/ }).click();
  await expect(m.locator('.scale-notes li.current')).toHaveCount(1, { timeout: 10000 });
  await expect(m.locator('.round-summary')).toContainText(/1라운드 결과|Round 1 result/, { timeout: 20000 });
  await expect(m.locator('.round-summary')).toContainText(/(가|이) (계속|들쭉날쭉)|consistently|unsteady/);
  await expect(m.locator('.round-cents li').first()).toHaveText(/^도 [+-]?\d+$/);
  await expect(m.locator('.round-cents li')).toHaveCount(9);
  await m.getByRole('button', { name: /멈춤|Stop/ }).click();
  await expect(m.locator('.session-summary')).toContainText(/이번 연습 전체|This session/);

  expect(errors).toEqual([]);
  await ctx.close();
});
