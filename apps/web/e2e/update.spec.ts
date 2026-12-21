import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openGroup, openStartScreen } from './helpers';

type Stage = 'before' | 'installing' | 'after';

const base = {
  notes: 'Neu: Updates direkt im Programm.',
  canInstall: true,
  checkedAt: '2026-12-21T09:00:00.000Z',
  checkError: null,
  installError: null,
  autoCheck: true,
};
const old = {
  ...base,
  current: '0.2.0',
  latest: '0.3.0',
  available: true,
  phase: 'idle',
  progress: 0,
};
const fresh = {
  ...base,
  current: '0.3.0',
  latest: '0.3.0',
  available: false,
  phase: 'idle',
  progress: 0,
};

/** Plays GitHub's side: a new version waits, then installs while the "server" restarts. */
async function mockUpdates(page: Page, initial: Stage = 'before') {
  let stage: Stage = initial;
  let polls = 0;
  const calls = { install: 0 };
  await page.route('**/api/update**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (url.endsWith('/install') && method === 'POST') {
      calls.install += 1;
      stage = 'installing';
      polls = 0;
      return route.fulfill({ status: 202, json: { ...old, phase: 'downloading', progress: 0.1 } });
    }
    if (stage === 'before') return route.fulfill({ json: old });
    if (stage === 'after') return route.fulfill({ json: fresh });
    polls += 1;
    if (polls === 1)
      return route.fulfill({ json: { ...old, phase: 'downloading', progress: 0.5 } });
    if (polls === 2) return route.fulfill({ json: { ...old, phase: 'restarting', progress: 1 } });
    if (polls === 3) return route.abort(); // the server is down while it swaps the files
    stage = 'after';
    return route.fulfill({ json: fresh });
  });
  return calls;
}

test('Neue Version: Banner am Start, Update in den Einstellungen, danach neu geladen', async ({
  page,
}) => {
  const calls = await mockUpdates(page);
  await openStartScreen(page);

  const banner = page.getByTestId('update-banner');
  await expect(banner).toContainText('Neue Version 0.3.0 ist da');
  await expect(page.getByRole('img', { name: 'Update verfügbar' })).toBeVisible();

  await page.getByTestId('update-banner-link').click();
  await expect(page.getByTestId('update-available')).toContainText('Version 0.3.0 ist verfügbar');
  await expect(page.getByTestId('update-available')).toContainText(
    'Neu: Updates direkt im Programm.',
  );
  await expect(page.getByTestId('update-current')).toHaveText('0.2.0');

  await page.getByTestId('update-install').click();
  await expect(page.getByTestId('update-progress')).toBeVisible();
  expect(calls.install).toBe(1);

  // The page reloads itself once the new version answers.
  await expect(page.getByTestId('update-current')).toHaveText('0.3.0', { timeout: 20_000 });
  await expect(page.getByTestId('update-uptodate')).toContainText('neueste Version');
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('update-banner')).toHaveCount(0);
});

test('Ohne Update: kein Banner, „Jetzt prüfen“ zeigt den Stand', async ({ page }) => {
  await mockUpdates(page, 'after');
  await openStartScreen(page);
  await expect(page.getByTestId('update-banner')).toHaveCount(0);
  await page.getByTestId('settings-link').click();
  await openGroup(page, 'update');
  await page.getByTestId('update-check').click();
  await expect(page.getByTestId('update-uptodate')).toBeVisible();
});

test('Update lässt sich ausschalten und ein Fehler beim Start wird angezeigt', async ({ page }) => {
  await page.route('**/api/update**', (route) => {
    const method = route.request().method();
    if (route.request().url().endsWith('/install')) {
      return route.fulfill({ status: 409, json: { error: 'Es läuft ein Spiel. Erst beenden.' } });
    }
    return route.fulfill({ json: method === 'GET' || method === 'POST' ? old : {} });
  });
  await openStartScreen(page);
  await page.getByTestId('settings-link').click();
  await openGroup(page, 'update');
  await page.getByTestId('update-install').click();
  await expect(page.getByTestId('update-error')).toContainText('Es läuft ein Spiel');
  await page.getByLabel('Beim Start nach Updates suchen').uncheck();
  await expect
    .poll(async () => (await (await page.request.get('/api/settings')).json()).updateCheck)
    .toBe(false);
  await page.getByLabel('Beim Start nach Updates suchen').check();
  await expect
    .poll(async () => (await (await page.request.get('/api/settings')).json()).updateCheck)
    .toBe(true);
});
