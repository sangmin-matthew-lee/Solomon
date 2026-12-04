import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { deleteCurrentScore, login, NWC_FIXTURE, uploadFile, waitForScore } from './helpers';

const OLD = path.resolve('fixtures/private/geu-sarang.nwc');

test('NWC 2.75 and older binary NWC upload and render', async ({ page }) => {
  await login(page);
  if (fs.existsSync(OLD)) {
    await uploadFile(page, OLD);
    await expect(page.getByText(/NoteWorthy Composer 2\.05/)).toBeVisible();
    await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
    await waitForScore(page);
    await expect(page.locator('.score-host g.syl').filter({ hasText: /[가-힣]/ }).first()).toBeVisible();
    await deleteCurrentScore(page);
  }
  await uploadFile(page, NWC_FIXTURE);
  await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
  await waitForScore(page);
  await expect(page.locator('.score-host g.syl').first()).toBeVisible();
  await deleteCurrentScore(page);
});
