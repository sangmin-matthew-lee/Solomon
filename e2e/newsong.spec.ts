import { expect, test } from '@playwright/test';
import { deleteCurrentScore, login } from './helpers';

test('leader creates a new SATB song and enters notes with the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.getByRole('link', { name: /새 곡 만들기|New song/ }).click();
  await page.getByLabel(/^제목$|^Title$/).fill('입력 테스트');
  await page.getByLabel(/마디 수|Measures/).fill('4');
  await page.getByRole('button', { name: /만들고 입력 시작|Create and start/ }).click();
  await page.waitForURL(/\/edit\/.*input=1/);
  await expect(page.locator('.score-host g.mRest, .score-host g.rest').first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('button', { name: /입력 \(N\)|Input \(N\)/ })).toHaveClass(/selected/);

  // quarter notes: C D E F, then a half note G and a half rest
  await page.keyboard.press('5');
  for (const k of ['c', 'd', 'e', 'f']) await page.keyboard.press(k);
  await page.keyboard.press('6');
  await page.keyboard.press('g');
  await page.keyboard.press('0');
  await expect(page.locator('.score-host g.note')).toHaveCount(5);
  // Shift+letter adds a chord note to the last note
  await page.keyboard.press('Shift+B');
  await expect(page.locator('.score-host g.note')).toHaveCount(6);
  await expect(page.locator('.score-host g.chord')).toHaveCount(1); // B joined the half-note G
  await page.screenshot({ path: 'test-results/newsong.png' });

  await page.getByRole('button', { name: /임시 저장|Save draft/ }).click();
  await expect(page.getByText(/^저장됨$|^Saved$/)).toBeVisible();
  await deleteCurrentScore(page);
  expect(errors).toEqual([]);
});
