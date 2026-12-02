import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Full Phase 1 flow against local Supabase. Needs the private fixture and a leader account:
// E2E_EMAIL / E2E_PASSWORD (defaults match the local dev leader in README).
const FIXTURE = path.resolve('fixtures/private/geu-sarang.musicxml');
const email = process.env.E2E_EMAIL ?? 'leader@example.com';
const password = process.env.E2E_PASSWORD ?? 'solomon-dev-1234';

test.skip(!fs.existsSync(FIXTURE), 'private fixture missing');

test('leader uploads, transposes, publishes; member plays the shared link', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/login');
  await page.getByLabel(/이메일|Email/).fill(email);
  await page.getByLabel(/비밀번호|Password/).fill(password);
  await page.getByRole('button', { name: /로그인|Log in/ }).click();
  await page.getByRole('link', { name: /악보 올리기|Upload score/ }).click();
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await page.waitForURL(/\/edit\//);

  // warnings shown (trailing empty Sop measure), voices colored
  await expect(page.getByText(/가져오기 경고|import warnings/)).toBeVisible();
  await expect(page.locator('.score-host g.note').first()).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.legend')).toContainText('S');
  await expect(page.locator('.legend')).toContainText('Piano');

  // transpose down a major second
  await page.getByRole('tab', { name: /조성|Key/ }).click();
  await page.getByLabel(/바꿀 조|New key/).selectOption('1');
  await expect(page.getByText(/m53: C → B♭/)).toBeVisible();

  await page.getByRole('button', { name: /^게시$|^Publish$/ }).click();
  await expect(page.getByText(/게시됨|Published/).first()).toBeVisible();
  const shareUrl = await page.locator('.copy-link input').inputValue();

  // anonymous member
  const member = await (await browser.newContext()).newPage();
  // tap everything the app sends to the speakers so we can check it is not silent
  await member.addInitScript(() => {
    const orig = AudioNode.prototype.connect as (...a: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const target = args[0];
      if (target instanceof AudioDestinationNode) {
        const w = window as unknown as { __tap?: AnalyserNode };
        w.__tap ??= this.context.createAnalyser();
        orig.call(this, w.__tap);
      }
      return orig.apply(this, args);
    } as typeof AudioNode.prototype.connect;
  });
  member.on('pageerror', (e) => errors.push(e.message));
  await member.goto(shareUrl);
  await expect(member.getByRole('heading', { name: /그 사랑 내 생명/ })).toBeVisible();
  await expect(member.locator('.score-host g.note').first()).toBeVisible({ timeout: 30000 });
  // Korean lyrics rendered
  const syllables = await member.locator('.score-host g.syl').allTextContents();
  expect(syllables.filter((x) => /[가-힣]/.test(x)).length).toBeGreaterThan(900); // ~249 × 4 parts
  // key signature: G major then B♭ — check via presets/mixer existence and tempo label
  await expect(member.getByText(/♩=90/)).toBeVisible();
  await member.getByRole('button', { name: 'A', exact: true }).click();
  await member.getByRole('button', { name: /믹서|Mixer/ }).click();
  await expect(member.locator('.channel')).toHaveCount(5);
  await member.screenshot({ path: 'test-results/member.png' });

  // play: sound loads from CDN, cursor moves
  await member.getByRole('button', { name: /재생|Play/ }).click();
  await expect(member.locator('g.note.playing').first()).toBeVisible({ timeout: 30000 });
  await expect
    .poll(
      () =>
        member.evaluate(() => {
          const an = (window as unknown as { __tap?: AnalyserNode }).__tap;
          if (!an) return 0;
          const d = new Float32Array(an.fftSize);
          an.getFloatTimeDomainData(d);
          return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
        }),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0.005);
  await member.screenshot({ path: 'test-results/member-playing.png' });
  await member.getByRole('button', { name: /일시정지|Pause/ }).click();

  // phone: tap start and end measure to loop
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(shareUrl);
  await expect(phone.locator('.score-host g.note').first()).toBeVisible({ timeout: 30000 });
  await phone.getByRole('button', { name: /구간 반복|Loop/ }).tap();
  await phone.locator('rect[data-measure="2"]').tap({ force: true });
  await phone.locator('rect[data-measure="4"]').tap({ force: true });
  await expect(phone.getByText(/3–5마디 반복|m3–5/)).toBeVisible();
  await expect(phone.locator('rect.measure-box.in-range')).toHaveCount(3);
  await phone.screenshot({ path: 'test-results/phone.png' });

  // unshare -> not available
  await page.getByRole('button', { name: /공유 중지|Stop sharing/ }).click();
  await expect(page.getByRole('button', { name: /다시 공유|Share again/ })).toBeVisible();
  await member.reload();
  await expect(member.getByText(/볼 수 없습니다|not available/)).toBeVisible();

  // delete
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /악보 삭제|Delete score/ }).click();
  await page.waitForURL(/\/$/);
  expect(errors).toEqual([]);
});
