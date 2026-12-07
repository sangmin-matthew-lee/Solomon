import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { deleteCurrentScore, FIXTURE, FIXTURE_PDF, login, uploadFixture, waitForScore } from './helpers';

test.skip(!fs.existsSync(FIXTURE), 'private fixture missing');

test('leader edits notes, lyrics, chords; proofreads against the PDF; saves', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await uploadFixture(page);
  await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
  await waitForScore(page);

  // Soprano's first notes (ids are deterministic: part 0) — m2 beat 4 (n0_3) and beat 4.5 (n0_4)
  const firstId = 'n0_3';
  const first = page.locator(`[id="${firstId}"]`);
  await first.click();
  await expect(page.locator(`[id="${firstId}"]`)).toHaveClass(/selected/);
  const visibleAccid = page.locator(`[id="${firstId}"] g.accid use`);
  await expect(visibleAccid).toHaveCount(0);
  await page.keyboard.press('ArrowDown'); // C♯ (in A major) → C♮: a natural sign appears
  await expect(visibleAccid).toHaveCount(1);
  await expect(page.getByRole('button', { name: /되돌리기|Undo/ })).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(visibleAccid).toHaveCount(0);

  // past the barline is refused with a message (whole note on beat 4 of m3)
  await page.locator('[id="n0_4"]').click();
  await page.keyboard.press('7');
  await expect(page.getByText(/마디를 넘을 수 없습니다|cannot cross the barline/)).toBeVisible();

  // lyrics: type a syllable on the first note, Space moves to the next
  await page.getByRole('button', { name: /^가사$|^Lyrics$/ }).click();
  await page.locator(`[id="${firstId}"]`).click();
  const box = page.getByRole('textbox', { name: /가사|Lyrics/ });
  await expect(box).toBeVisible();
  await box.fill('솔');
  await box.press('Space');
  await expect(page.locator('.score-host g.syl').filter({ hasText: '솔' }).first()).toBeVisible();
  await expect(box).toHaveValue(/./); // next note's existing syllable loaded
  await box.press('Escape');

  // shift lyrics one note later from the first note, then undo
  await page.locator(`[id="${firstId}"]`).click();
  await page.getByRole('textbox', { name: /가사|Lyrics/ }).press('Escape');
  await page.getByRole('button', { name: /가사 한 칸 뒤로|Lyrics one note later/ }).click();
  await expect(page.locator(`[id="${firstId}"] g.syl`)).toHaveCount(0);
  await expect(page.locator('.score-host g.syl').filter({ hasText: '솔' }).first()).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.locator(`[id="${firstId}"] g.syl`).filter({ hasText: '솔' })).toHaveCount(1);

  // Sing Along karaoke line override on the selected syllable
  await page.locator(`[id="${firstId}"]`).click();
  await page.getByRole('textbox', { name: /가사|Lyrics/ }).press('Escape');
  const karaoke = page.getByLabel(/노래방 줄|Karaoke line/);
  await karaoke.selectOption('break');
  await expect(karaoke).toHaveValue('break');

  // chord symbol
  await page.getByRole('button', { name: /^코드$|^Chords$/ }).click();
  await page.locator(`[id="${firstId}"]`).click();
  const chord = page.getByRole('textbox', { name: /코드|Chords/ });
  await chord.fill('F#m7');
  await chord.press('Enter');
  await expect(page.locator('.score-host g.harm').first()).toBeVisible();

  // input mode: add a measure at the end and write two notes into it
  await page.getByRole('button', { name: /^선택$|^Select$/ }).click();
  await page.getByRole('button', { name: /마디 추가|Add measure/ }).click();
  await page.getByRole('button', { name: /입력|Input/ }).click();

  // proofreading + PDF side by side
  await page.getByRole('button', { name: /교정 체크|Proofread/ }).click();
  await page.locator('.proof-panel button', { hasText: /^2$/ }).click(); // n0_3 is in m2
  await page.locator('.proof-panel button', { hasText: /^3$/ }).click();
  await expect(page.locator('.proof-panel')).toContainText(/2 \/ 72/);
  await page.getByRole('button', { name: /원본 PDF|Original PDF/ }).click();
  await page.locator('.pdf-pane input[type=file]').setInputFiles(FIXTURE_PDF);
  await expect(page.locator('.pdf-pane canvas')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.pdf-pane select')).toBeVisible();
  // edit a checked measure → flagged
  await page.locator(`[id="${firstId}"]`).click();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.proof-panel')).toContainText(/1/);
  await expect(page.locator('.proof-panel button.flagged')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/editor-split.png' });

  // save, reload, edits persist
  await page.getByRole('button', { name: /임시 저장|Save draft/ }).click();
  await expect(page.getByText(/^저장됨$|^Saved$/)).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: /음표·가사|Notes & lyrics/ }).click();
  await waitForScore(page);
  await expect(page.locator('.score-host g.syl').filter({ hasText: '솔' }).first()).toBeVisible();
  await expect(page.locator('.score-host g.harm').first()).toBeVisible();
  await page.getByRole('button', { name: /교정 체크|Proofread/ }).click();
  await expect(page.locator('.proof-panel button.flagged')).toHaveCount(1);
  await expect(page.locator('.proof-panel')).toContainText(/2 \/ 72/);
  await page.getByRole('button', { name: /^가사$|^Lyrics$/ }).click();
  await page.locator(`[id="${firstId}"]`).click();
  await page.getByRole('textbox', { name: /가사|Lyrics/ }).press('Escape');
  await expect(page.getByLabel(/노래방 줄|Karaoke line/)).toHaveValue('break');

  await deleteCurrentScore(page);
  expect(errors).toEqual([]);
});
