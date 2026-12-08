import { expect, test } from '@playwright/test';
import { openStartScreen } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.put('/api/source', { data: { active: 'simulator' } });
});

test('Spieler umbenennen, entfernen und wiederherstellen', async ({ page, request }) => {
  const name = `Tipp${Date.now() % 100000}`;
  await request.post('/api/players', { data: { name } });

  await openStartScreen(page);
  const pool = page.getByTestId('pool');
  await expect(pool.getByRole('button', { name, exact: true })).toBeVisible();

  await page.getByTestId('manage-players').click();
  const row = page
    .getByTestId('player-admin-row')
    .filter({ has: page.getByLabel(`Farbe von ${name}`) });
  await expect(row.getByTestId('player-callname')).toHaveValue(name);

  // Umbenennen: die Aussprache zieht mit, solange sie dem Namen entsprach.
  const renamed = `${name}x`;
  await row.getByTestId('player-name').fill(renamed);
  await row.getByTestId('player-save').click();
  const renamedRow = page
    .getByTestId('player-admin-row')
    .filter({ has: page.getByLabel(`Farbe von ${renamed}`) });
  await expect(renamedRow.getByTestId('player-callname')).toHaveValue(renamed);

  // Entfernen blendet aus; das Spiel kann den Spieler nicht mehr aufstellen.
  await renamedRow.getByTestId('player-remove').click();
  await expect(renamedRow).toHaveAttribute('data-archived', 'true');
  await page.getByTestId('settings-back').click();
  await expect(pool.getByRole('button', { name: renamed, exact: true })).toHaveCount(0);

  // Wiederherstellen bringt ihn zurück.
  await page.getByTestId('manage-players').click();
  await page
    .getByTestId('player-admin-row')
    .filter({ has: page.getByLabel(`Farbe von ${renamed}`) })
    .getByTestId('player-restore')
    .click();
  await page.getByTestId('settings-back').click();
  await expect(pool.getByRole('button', { name: renamed, exact: true })).toBeVisible();
});
