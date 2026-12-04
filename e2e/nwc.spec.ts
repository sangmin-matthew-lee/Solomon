import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { deleteCurrentScore, login, waitForScore } from './helpers';

const V275 = path.resolve('fixtures/nwc2musicxml/24_AmazingGrace.nwc');
const OLD = path.resolve('fixtures/private/geu-sarang.nwc');

test('NWC 2.75 and older binary NWC upload and render', async ({ page }) => {
  await login(page);
  if (fs.existsSync(OLD)) {
    await page.goto('/new');
    await page.locator('input[type=file]').setInputFiles(OLD);
    await page.waitForURL(/\/edit\//, { timeout: 30000 });
    await expect(page.getByText(/NoteWorthy Composer 2\.05/)).toBeVisible();
    await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
    await waitForScore(page);
    await expect(page.locator('.score-host g.syl').filter({ hasText: /[가-힣]/ }).first()).toBeVisible();
    await deleteCurrentScore(page);
  }
  await page.goto('/new');
  await page.locator('input[type=file]').setInputFiles(V275);
  await page.waitForURL(/\/edit\//);
  await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
  await waitForScore(page);
  await expect(page.locator('.score-host g.syl').first()).toBeVisible();
  await deleteCurrentScore(page);
});
