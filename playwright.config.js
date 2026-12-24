const { defineConfig } = require('@playwright/test');
const fs = require('node:fs');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3011';
const port = new URL(baseURL).port || '80';
const installedChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    ...(fs.existsSync(installedChrome) ? { channel: 'chrome' } : {}),
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'node tests/e2e/fixture-server.js',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: { E2E_PORT: port }
  }
});
