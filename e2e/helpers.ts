import { expect, type Page } from '@playwright/test';
import path from 'node:path';

export const FIXTURE = path.resolve('fixtures/private/geu-sarang.musicxml');
export const FIXTURE_PDF = path.resolve('fixtures/private/geu-sarang.pdf');
const email = process.env.E2E_EMAIL ?? 'leader@example.com';
const password = process.env.E2E_PASSWORD ?? 'solomon-dev-1234';

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel(/이메일|Email/).fill(email);
  await page.getByLabel(/비밀번호|Password/).fill(password);
  await page.getByRole('button', { name: /로그인|Log in/ }).click();
  await page.waitForURL((u) => u.pathname === '/');
}

export async function uploadFixture(page: Page) {
  await page.getByRole('link', { name: /악보 올리기|Upload score/ }).click();
  await page.locator('input[type=file]').setInputFiles(FIXTURE);
  await page.waitForURL(/\/edit\//);
}

export async function deleteCurrentScore(page: Page) {
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /악보 삭제|Delete score/ }).click();
  await page.waitForURL((u) => u.pathname === '/');
}

export async function waitForScore(page: Page) {
  await expect(page.locator('.score-host g.note').first()).toBeVisible({ timeout: 30000 });
}
