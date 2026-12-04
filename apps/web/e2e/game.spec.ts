import { expect, test } from '@playwright/test';
import { openStartScreen, startMatch, takeout, throwDart, turn } from './helpers';

test('501 Double Out mit 3 Spielern: ein Leg bis zum Checkout', async ({ page }) => {
  await startMatch(page, ['Jonas', 'Lisa', 'Tom']);

  await expect(page.getByTestId('player-row')).toHaveCount(3);
  await expect(page.getByTestId('active-remaining')).toHaveText('501');

  // Runde 1: Jonas wirft 180, die anderen daneben.
  await throwDart(page, 'T20');
  await expect(page.getByTestId('active-remaining')).toHaveText('441');
  await expect(page.getByTestId('hit-field')).toHaveAttribute('data-segment', 'T20');
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await expect(page.getByTestId('active-remaining')).toHaveText('321');
  await expect(page.getByTestId('turn-status')).toHaveText('Darts ziehen');
  await takeout(page);
  await expect(page.getByTestId('active-name')).toHaveText('Lisa');
  await turn(page, ['Miss', 'Miss', 'Miss']);
  await expect(page.getByTestId('active-name')).toHaveText('Tom');
  await turn(page, ['Miss', 'Miss', 'Miss']);

  // Runde 2.
  await expect(page.getByTestId('active-name')).toHaveText('Jonas');
  await turn(page, ['T20', 'T20', 'T20']);
  await turn(page, ['Miss', 'Miss', 'Miss']);
  await turn(page, ['Miss', 'Miss', 'Miss']);

  // Runde 3: 141 Rest, Checkout T20 T19 D12 mit Vorschlag in der Leiste.
  await expect(page.getByTestId('active-remaining')).toHaveText('141');
  await throwDart(page, 'T20');
  await expect(page.getByTestId('dart-slot').nth(1)).toHaveAttribute('data-hint', /.+/);
  await throwDart(page, 'T19');
  await expect(page.getByTestId('active-remaining')).toHaveText('24');
  await expect(page.getByTestId('checkout-bar').locator('[data-kind="suggested"]')).toHaveText(
    'D12',
  );
  // Der Vorschlag steht auch im freien Dart-Feld und wird nach jedem Wurf neu berechnet.
  await expect(page.getByTestId('dart-slot').nth(2)).toHaveAttribute('data-hint', 'D12');
  await throwDart(page, 'D12');

  await expect(page.getByRole('dialog')).toContainText('Jonas gewinnt das Spiel');
  await expect(page.getByTestId('ranking').getByRole('listitem').first()).toContainText('Jonas');
});

test('15 Spieler: alle sichtbar, der aktive Spieler bleibt im Bild', async ({ page, request }) => {
  for (let i = 5; i <= 15; i++) {
    await request.post('/api/players', { data: { name: `Spieler ${i}` } });
  }
  await openStartScreen(page);
  await page.getByRole('button', { name: 'Alle aufstellen' }).click();
  await page.getByTestId('start').click();

  const rows = page.getByTestId('player-row');
  expect(await rows.count()).toBeGreaterThanOrEqual(15);

  // Spieler für Spieler weiterschalten, bis weit unten in der Liste.
  for (let i = 0; i < 12; i++) await page.getByTestId('next-player').click();
  await expect(page.locator('[data-testid="player-row"][data-active="true"]')).toBeInViewport();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test('Ohne Verbindung zur Wurferkennung lässt sich kein Spiel starten', async ({ page }) => {
  await openStartScreen(page);
  const toggle = page.getByLabel('Verbindung getrennt simulieren');
  await toggle.click(); // the box follows the server state, so it flips a moment later
  await expect(toggle).toBeChecked();
  try {
    await expect(page.getByTestId('connection-pill')).toContainText('Keine Verbindung');
    await page.getByTestId('pool').getByRole('button', { name: 'Jonas', exact: true }).click();
    await expect(page.getByTestId('start')).toBeDisabled();
    await expect(page.getByTestId('start-reason')).not.toBeEmpty();
  } finally {
    await toggle.click();
  }
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId('connection-pill')).toContainText('Bereit');
  await expect(page.getByTestId('start')).toBeEnabled();
});
