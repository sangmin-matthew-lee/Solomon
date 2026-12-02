import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // tests share one leader account and the sample CDN; run them one at a time
  workers: 1,
  timeout: 120_000,
  use: { baseURL: 'http://localhost:5173', viewport: { width: 1200, height: 900 } },
  webServer: { command: 'npm run dev -- --port 5173 --strictPort', url: 'http://localhost:5173', reuseExistingServer: true },
});
