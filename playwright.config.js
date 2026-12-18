import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 20000,
  expect: { timeout: 5000 },
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', channel: 'msedge', headless: true, screenshot:'only-on-failure' },
  webServer: { command: 'node scripts/preview.mjs', url: 'http://127.0.0.1:4173/health', reuseExistingServer: false },
});
