import { expect, test } from '@playwright/test';
import path from 'node:path';
import { login } from './helpers';

const NWC = path.resolve('fixtures/nwc2musicxml/24_AmazingGrace.nwc');

test('leader posts/unposts from the main page and deletes several scores at once', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  // two uploads of the same small file
  for (let i = 0; i < 2; i++) {
    await page.goto('/new');
    await page.locator('input[type=file]').setInputFiles(NWC);
    await page.waitForURL(/\/edit\//);
  }
  await page.goto('/');
  const rows = page.locator('.song-list li').filter({ hasText: 'Amazing Grace' });
  await expect(rows).toHaveCount(2);
  const first = rows.first();
  const toggle = first.getByRole('switch');
  await expect(toggle).not.toBeChecked();

  // post: publishes and shares
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(first.locator('.badge')).toHaveText(/^게시됨$|^Published$/);
  // stop posting
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(first.locator('.badge')).toHaveText(/공유 중지|Sharing off/);
  // post again: shares the already-published version
  await toggle.click();
  await expect(toggle).toBeChecked();

  // bulk delete both
  for (const cb of await rows.locator('input[type=checkbox]:not([role=switch])').all()) await cb.check();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /선택 삭제 \(2\)|Delete selected \(2\)/ }).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByRole('button', { name: /선택 삭제 \(0\)|Delete selected \(0\)/ })).toBeDisabled();
  expect(errors).toEqual([]);
});
