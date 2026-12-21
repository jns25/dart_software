import { expect, test } from '@playwright/test';
import { openStartScreen } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.delete('/api/settings');
  await request.put('/api/source', { data: { active: 'simulator' } });
});

test('Reihenfolge per Ziehen am Griff und mit den Pfeiltasten ändern', async ({ page }) => {
  await openStartScreen(page);
  for (const name of ['Jonas', 'Lisa', 'Tom']) {
    await page.getByTestId('pool').getByRole('button', { name, exact: true }).click();
  }
  const rows = page.getByTestId('lineup').getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Jonas');

  // Jonas am Griff nach ganz unten ziehen.
  const grip = page.getByRole('button', { name: 'Jonas verschieben' });
  const from = (await grip.boundingBox())!;
  const to = (await page.getByRole('button', { name: 'Tom verschieben' }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2 + 12, { steps: 10 });
  // Während des Ziehens schwebt die Zeile und die Reihenfolge ist schon sichtbar.
  await expect(rows.nth(2)).toContainText('Jonas');
  await expect(rows.nth(2)).toHaveAttribute('data-dragging', 'true');
  await page.mouse.up();
  await expect(rows.nth(0)).toContainText('Lisa');
  await expect(rows.nth(1)).toContainText('Tom');
  await expect(rows.nth(2)).toContainText('Jonas');
  await expect(rows.nth(2)).toHaveAttribute('data-dragging', 'false');

  // Mit Tastatur: Griff fokussieren, Pfeil nach oben.
  await grip.focus();
  await page.keyboard.press('ArrowUp');
  await expect(rows.nth(1)).toContainText('Jonas');
  await expect(grip).toBeFocused();

  // Escape bricht ein Ziehen ab.
  const lisa = (await page.getByRole('button', { name: 'Lisa verschieben' }).boundingBox())!;
  await page.mouse.move(lisa.x + lisa.width / 2, lisa.y + lisa.height / 2);
  await page.mouse.down();
  await page.mouse.move(lisa.x + lisa.width / 2, lisa.y + 120, { steps: 6 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(rows.nth(0)).toContainText('Lisa');

  // Das Spiel beginnt mit dem Ersten der neuen Reihenfolge.
  await page.getByTestId('start').click();
  await expect(page.getByTestId('active-name')).toHaveText('Lisa');
});
