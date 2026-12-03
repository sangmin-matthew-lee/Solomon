import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { deleteCurrentScore, login, waitForScore } from './helpers';

const NWC = path.resolve('fixtures/nwc2musicxml/24_AmazingGrace.nwc');

test('exports, print, metronome/count-in and listening in another key', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const stubPrint = () => {
    window.print = () => {
      const w = window as unknown as { __printed?: number };
      w.__printed = document.querySelectorAll('.print-page svg').length;
      setTimeout(() => window.dispatchEvent(new Event('afterprint')), 10);
    };
  };
  await page.addInitScript(stubPrint);
  await login(page);
  await page.goto('/new');
  await page.locator('input[type=file]').setInputFiles(NWC);
  await page.waitForURL(/\/edit\//);

  // exports in the leader editor
  for (const [kind, ext] of [
    ['musicxml', '.musicxml'],
    ['midi', '.mid'],
  ] as const) {
    const dl = page.waitForEvent('download');
    await page.getByLabel(/내보내기|Export/).selectOption(kind);
    const file = await dl;
    expect(file.suggestedFilename().endsWith(ext)).toBe(true);
    const p = await file.path();
    const head = fs.readFileSync(p).subarray(0, 4).toString('latin1');
    expect(head).toBe(kind === 'midi' ? 'MThd' : '<?xm');
  }
  await page.getByLabel(/내보내기|Export/).selectOption('pdf');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0)).toBeGreaterThan(0);
  await expect(page.locator('.print-root')).toHaveCount(0);

  await page.getByRole('button', { name: /^게시$|^Publish$/ }).click();
  await expect(page.getByText(/게시됨|Published/).first()).toBeVisible();
  const shareUrl = await page.locator('.copy-link input').inputValue();

  const member = await (await browser.newContext()).newPage();
  await member.addInitScript(stubPrint);
  member.on('pageerror', (e) => errors.push(e.message));
  await member.goto(shareUrl);
  await waitForScore(member);

  const keySig = () => member.locator('.score-host g.keySig').first().locator('use').count();
  const before = await keySig();
  await member.getByLabel(/내 조로 듣기|Listen in another key/).selectOption(before === 4 ? '2' : '4');
  await expect.poll(keySig).not.toBe(before);
  // saved per device: survives a reload
  await member.reload();
  await waitForScore(member);
  await expect.poll(keySig).not.toBe(before);

  // voice sound: choir by default, piano remembered after reload
  await expect(member.getByRole('button', { name: /^합창$|^Choir$/ })).toHaveAttribute('aria-pressed', 'true');
  await member.getByRole('button', { name: /^피아노$|^Piano$/ }).click();
  await member.reload();
  await waitForScore(member);
  await expect(member.getByRole('button', { name: /^피아노$|^Piano$/ })).toHaveAttribute('aria-pressed', 'true');
  await member.getByRole('button', { name: /^합창$|^Choir$/ }).click();

  await member.getByLabel(/메트로놈|Metronome/).check();
  await member.getByLabel(/예비박|Count-in/).check();
  await member.getByRole('button', { name: /재생|Play/ }).click();
  await expect(member.getByRole('button', { name: /일시정지|Pause/ })).toBeVisible({ timeout: 30000 });
  await member.waitForTimeout(1500);
  await member.getByRole('button', { name: /일시정지|Pause/ }).click();

  await member.getByRole('button', { name: /인쇄|Print/ }).click();
  await expect.poll(() => member.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0)).toBeGreaterThan(0);
  await member.close();

  await deleteCurrentScore(page);
  expect(errors).toEqual([]);
});
