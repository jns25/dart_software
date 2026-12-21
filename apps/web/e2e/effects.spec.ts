import { expect, test } from '@playwright/test';
import { startMatch, takeout, throwDart, turn } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.delete('/api/settings');
  await request.put('/api/source', { data: { active: 'simulator' } });
});

test('Besondere Momente: 180, Checkout-Leuchten, Bust und Form-Kurve', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startMatch(page, ['Jonas', 'Lisa']);

  // Noch kein Moment und kein Leuchten zu Beginn.
  await expect(page.getByTestId('moment')).toHaveCount(0);
  await expect(page.getByTestId('board-guide')).toHaveCount(0);

  // 180: der Schriftzug erscheint, bevor das Board geleert wird.
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await expect(page.getByTestId('moment')).toContainText('180');
  await takeout(page);
  await turn(page, ['Miss', 'Miss', 'Miss']);

  await turn(page, ['T20', 'T20', 'T20']);
  await turn(page, ['Miss', 'Miss', 'Miss']);

  // 141 Rest: nach dem ersten Dart ist ein Finish möglich, seine Felder leuchten auf der Scheibe.
  await expect(page.getByTestId('active-remaining')).toHaveText('141');
  await throwDart(page, 'T20');
  await expect(page.getByTestId('board-guide')).toBeVisible();
  await expect(page.getByTestId('board-guide').locator('path').first()).toBeAttached();

  // Überworfen: die Punktzahl markiert den Bust.
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await expect(page.getByTestId('active-remaining')).toHaveAttribute('data-bust', 'true');
  await takeout(page);

  // Nach drei beendeten Aufnahmen zeigt Jonas' Zeile die Form-Kurve, Lisas nicht mehr als sie hat.
  await expect(page.getByTestId('player-row').first().getByTestId('form-curve')).toBeVisible();
  expect(errors).toEqual([]);
});
