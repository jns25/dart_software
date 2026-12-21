import { expect, test } from '@playwright/test';
import { openStartScreen } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.put('/api/source', { data: { active: 'simulator' } });
});

test('Spieler direkt auf der Startseite umbenennen, entfernen und wiederherstellen', async ({
  page,
  request,
}) => {
  const name = `Tipp${Date.now() % 100000}`;
  await request.post('/api/players', { data: { name } });

  await openStartScreen(page);
  const pool = page.getByTestId('pool');
  await expect(pool.getByRole('button', { name, exact: true })).toBeVisible();

  // Umbenennen: die Aussprache zieht mit, solange sie dem Namen entsprach.
  const renamed = `${name}x`;
  await page.getByRole('button', { name: `${name} bearbeiten` }).click();
  await page.getByTestId('player-name').fill(renamed);
  await page.getByTestId('player-save').click();
  await expect(pool.getByRole('button', { name: renamed, exact: true })).toBeVisible();
  await expect(page.getByTestId('player-editor')).toHaveCount(0);
  const players = (await (await request.get('/api/players')).json()) as {
    name: string;
    callName: string;
  }[];
  expect(players.find((p) => p.name === renamed)?.callName).toBe(renamed);

  // Entfernen blendet aus; das Spiel kann den Spieler nicht mehr aufstellen.
  await page.getByRole('button', { name: `${renamed} bearbeiten` }).click();
  await page.getByTestId('player-remove').click();
  await expect(pool.getByRole('button', { name: renamed, exact: true })).toHaveCount(0);

  // Wiederherstellen bringt ihn zurück.
  await page.getByText(/Entfernte Spieler/).click();
  await page.getByRole('button', { name: `${renamed} wiederherstellen` }).click();
  await expect(pool.getByRole('button', { name: renamed, exact: true })).toBeVisible();
});
