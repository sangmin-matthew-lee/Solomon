import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { deleteCurrentScore, login, waitForScore } from './helpers';

const V275 = path.resolve('fixtures/nwc2musicxml/24_AmazingGrace.nwc');
const OLD = path.resolve('fixtures/private/geu-sarang.nwc');

test('NWC 2.75 uploads and renders; older NWC gets a clear message', async ({ page }) => {
  await login(page);
  if (fs.existsSync(OLD)) {
    await page.goto('/new');
    await page.locator('input[type=file]').setInputFiles(OLD);
    await expect(page.getByText(/2\.05.*2\.75/)).toBeVisible();
  }
  await page.goto('/new');
  await page.locator('input[type=file]').setInputFiles(V275);
  await page.waitForURL(/\/edit\//);
  await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
  await waitForScore(page);
  await expect(page.locator('.score-host g.syl').first()).toBeVisible();
  await deleteCurrentScore(page);
});
