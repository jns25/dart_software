import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const SERVER_PORT = 4412;
const WEB_PORT = 5174;
// Own data folder per run, so the tests never touch the real database.
const DATA_DIR = mkdtempSync(join(tmpdir(), 'willy-pally-e2e-'));

/**
 * E2E runs against a fresh server with its own temporary data folder with the simulator (no cameras needed) and the Vite dev
 * server in front of it. It uses the installed Chrome, so no browser download is required.
 */
export default defineConfig({
  testDir: 'e2e',
  // One shared server holds one match at a time.
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @willy-pally/server start',
      url: `http://127.0.0.1:${SERVER_PORT}/api/health`,
      env: {
        WP_PORT: String(SERVER_PORT),
        WP_SOURCE: 'simulator',
        WP_SEED_PLAYERS: '1',
        // The tests never talk to GitHub; the update screens are driven with mocked answers.
        WP_UPDATE: '0',
        WP_DATA_DIR: DATA_DIR,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @willy-pally/web dev',
      url: `http://localhost:${WEB_PORT}`,
      env: { WP_WEB_PORT: String(WEB_PORT), WP_SERVER: `http://127.0.0.1:${SERVER_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
