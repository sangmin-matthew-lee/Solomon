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

test('vocal range: go down first, skip, rise, stop; result kept on the device and deleted', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext();
  const m = await ctx.newPage();
  await m.addInitScript(fakeMic);
  const errors: string[] = [];
  m.on('pageerror', (e) => errors.push(e.message));
  await m.goto('/practice?part=T');
  await m.getByRole('tab', { name: /음역 측정|Vocal range/ }).click();
  await expect(m.getByText(/진성|chest voice/)).toBeVisible();
  // the octave toggle is not offered here (strict octave always)
  await expect(m.getByLabel(/옥타브까지 정확히|Exact octave/)).toHaveCount(0);
  await expect(m.locator('.target-name strong')).toHaveText('B2'); // tenor start
  await m.getByLabel(/음마다 기준음 듣기|Play each note first/).uncheck();
  await m.getByRole('button', { name: /마이크 켜기|Turn on mic/ }).click();
  await expect(m.getByRole('button', { name: /마이크 끄기|Turn off mic/ })).toBeVisible({ timeout: 15000 });

  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const hzOf = (name: string) => {
    const [, pc, oct] = name.match(/^([A-G]#?)(\d)$/)!;
    const midi = (Number(oct) + 1) * 12 + NAMES.indexOf(pc);
    return 440 * 2 ** ((midi - 69) / 12);
  };
  const target = m.locator('.target-name strong');
  const sing = async (name: string, next: string) => {
    await expect(target).toHaveText(name);
    await m.evaluate((hz) => (window as unknown as { __setTone: (hz: number) => void }).__setTone(hz), hzOf(name));
    await expect(target).toHaveText(next, { timeout: 10000 });
  };

  await m.evaluate((hz) => (window as unknown as { __setTone: (hz: number) => void }).__setTone(hz), hzOf('B2'));
  await m.getByRole('button', { name: /^측정 시작$|^Start measuring$/ }).click();
  await expect(target).toHaveText('A#2', { timeout: 10000 }); // B2 passed → going down first
  await expect(m.getByText(/더 낮은 음도|go lower/)).toBeVisible();
  await sing('A#2', 'A2');
  await m.getByRole('button', { name: /못 내겠어요|Can't sing this/ }).click();
  await sing('C3', 'C#3'); // back up from start + 1
  await expect(m.locator('.mini-keyboard .key.achieved')).toHaveCount(3);
  await sing('C#3', 'D3');
  await sing('D3', 'D#3');
  await m.getByRole('button', { name: /더 이상 못 올라가요|can't go higher/ }).click();

  const headline = m.locator('.range-headline');
  await expect(headline).toHaveText(/A#2 ~ D3|A#2 – D3/);
  await expect(m.getByText(/4반음|4 semitones/)).toBeVisible();
  await expect(m.locator('.range-comfy')).toContainText(/A#2 ~ D3|A#2 – D3/);
  await expect(m.locator('.range-comfy')).toContainText(/추정값|estimate/);
  // one-octave keyboard: C stacked with octave 3 only, A# with octave 2; legend for octaves 2 and 3
  await expect(m.locator('svg.octave-keyboard .octave-seg')).toHaveCount(5);
  await expect(m.locator('.octave-legend li')).toHaveCount(2);
  // all of A#2–D3 fits the bass clef; on the treble clef nothing is readable, so it is hidden
  await expect(m.locator('.range-staff')).toHaveCount(1);
  await expect(m.locator('.range-staff figcaption')).toContainText(/낮은음자리표|Bass clef/);
  // marking a note strained shrinks the estimate below 3 notes in a row
  await m.locator('.range-table tr', { hasText: 'C3' }).getByRole('button', { name: /힘들었음|Strained/ }).click();
  await expect(m.locator('.range-comfy')).toContainText(/3개 미만|fewer than 3/);
  await m.getByLabel(/전체 건반|full keyboard/).check();
  await expect(m.locator('.mini-keyboard .key.achieved')).toHaveCount(5);

  // kept on this device
  await m.reload();
  await m.getByRole('tab', { name: /음역 측정|Vocal range/ }).click();
  await expect(headline).toHaveText(/A#2 ~ D3|A#2 – D3/);
  await expect(m.locator('.range-comfy')).toContainText(/3개 미만|fewer than 3/);

  m.once('dialog', (d) => void d.accept());
  await m.getByRole('button', { name: /결과 삭제|Delete result/ }).click();
  await expect(headline).toHaveCount(0);
  await expect(m.getByRole('button', { name: /^측정 시작$|^Start measuring$/ })).toBeVisible();
  expect(await m.evaluate(() => localStorage.getItem('solomon.practice.range'))).toBeNull();

  expect(errors).toEqual([]);
  await ctx.close();
});
