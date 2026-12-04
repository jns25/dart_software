import { expect, test } from '@playwright/test';
import { startMatch, throwDart, turn } from './helpers';

test.beforeEach(async ({ request }) => {
  await request.put('/api/source', { data: { active: 'simulator' } });
});

test('Statistik: Kennzahlen, Zeitraum, Verlauf und Trefferverteilung nach einem Spiel', async ({
  page,
  request,
}) => {
  // Eigene Spieler, damit Spiele aus anderen Tests die Zahlen nicht verändern.
  const name = `Stat${Date.now() % 100000}`;
  const other = `${name}Gegner`;
  for (const n of [name, other]) await request.post('/api/players', { data: { name: n } });

  await startMatch(page, [name, other]);
  await turn(page, ['T20', 'T20', 'T20']);
  await turn(page, ['Miss', 'Miss', 'Miss']);
  await turn(page, ['T20', 'T20', 'T20']);
  await turn(page, ['Miss', 'Miss', 'Miss']);
  await throwDart(page, 'T20');
  await throwDart(page, 'T19');
  await throwDart(page, 'D12');
  await expect(page.getByRole('dialog')).toContainText(`${name} gewinnt das Spiel`);

  await page.goto('/#/statistik');
  await page.getByTestId('stats-player').selectOption({ label: name });
  // Simulator-Würfe zählen erst mit dem Haken.
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await page.getByTestId('stats-simulator').check();

  await expect(page.getByTestId('stat-average')).toContainText('167,0');
  await expect(page.getByTestId('stat-matches')).toContainText('1 von 1');
  await expect(page.getByTestId('stat-legs')).toContainText('1');
  await expect(page.getByTestId('stat-finish')).toContainText('141');
  await expect(page.getByTestId('stat-180')).toContainText('2');
  await expect(page.getByTestId('stat-doubles')).toContainText('100 %');
  await expect(page.getByTestId('stats-trend')).toBeVisible();
  await expect(page.getByTestId('board-heat').locator('path').first()).toBeVisible();

  // Der Gegner hat nur Fehlwürfe geworfen.
  await page.getByTestId('stats-player').selectOption({ label: other });
  await expect(page.getByTestId('stat-average')).toContainText('0,0');
  await expect(page.getByTestId('stat-matches')).toContainText('0 von 1');

  await page.getByTestId('range-today').click();
  await expect(page.getByTestId('stat-darts')).toContainText('6');
  await page.getByTestId('stats-back').click();
  await expect(page.getByTestId('start')).toBeVisible();
});
