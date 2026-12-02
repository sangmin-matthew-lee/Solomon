import fs from 'node:fs';
import path from 'node:path';

/** Copyrighted fixture: lives in gitignored fixtures/private/. Tests skip when absent. */
export const FIXTURE_PATH = path.resolve(__dirname, '../../fixtures/private/geu-sarang.musicxml');
export const hasFixture = fs.existsSync(FIXTURE_PATH);
export const loadFixture = () => fs.readFileSync(FIXTURE_PATH, 'utf8');
