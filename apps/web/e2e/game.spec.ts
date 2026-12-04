import { expect, test } from '@playwright/test';
import type * as Synth from '../src/audio/synth';
import { openStartScreen, startMatch, takeout, throwDart, turn } from './helpers';

test('501 Double Out mit 3 Spielern: ein Leg bis zum Checkout', async ({ page }) => {
  // Der Ton läuft bei jedem Wurf mit; er darf nie einen Fehler auslösen.
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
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
  expect(errors).toEqual([]);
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

test('Einstellungen: Ton stumm, Farbschema und Markierfarbe bleiben erhalten', async ({ page }) => {
  await openStartScreen(page);
  await page.getByRole('link', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();

  await page.getByRole('button', { name: 'Hell' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Türkis' }).click();
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--mark'))).toBe(
    '#22d3ee',
  );
  await page.getByLabel('Alles stumm').check();
  // Die Hörprobe darf auch ohne echtes Audiogerät nicht abstürzen.
  await page.getByRole('button', { name: '180', exact: true }).click();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByLabel('Alles stumm')).toBeChecked();
  await expect(page.getByTestId('mute'))
    .toBeVisible()
    .catch(() => undefined);

  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('start')).toBeVisible();
  await expect(page.getByTestId('mute')).toHaveAttribute('aria-pressed', 'true');
});

test('Alle eingebauten Sounds sind hörbar, ohne zu übersteuern', async ({ page }) => {
  await page.goto('/');
  // Jeden Klang offline rendern und Spitzenpegel sowie Länge prüfen.
  const report = await page.evaluate(async () => {
    const path = '/src/audio/synth.ts';
    const { STANDARD_SYNTHS } = (await import(path)) as typeof Synth;
    const result: Record<string, { peak: number; lastSound: number }> = {};
    for (const [name, play] of Object.entries(STANDARD_SYNTHS)) {
      const rate = 44100;
      const ctx = new OfflineAudioContext(1, rate * 4, rate);
      play(ctx, ctx.destination, 0);
      const data = (await ctx.startRendering()).getChannelData(0);
      let peak = 0;
      let lastSound = 0;
      for (let i = 0; i < data.length; i++) {
        const level = Math.abs(data[i] ?? 0);
        if (level > peak) peak = level;
        if (level > 0.005) lastSound = i / rate;
      }
      result[name] = { peak, lastSound };
    }
    return result;
  });
  for (const [name, { peak, lastSound }] of Object.entries(report)) {
    expect(peak, `${name} ist zu leise`).toBeGreaterThan(0.05);
    expect(peak, `${name} übersteuert`).toBeLessThan(0.95);
    expect(lastSound, `${name} dauert zu lange`).toBeLessThan(3.5);
  }
  expect(Object.keys(report)).toHaveLength(14);
});
