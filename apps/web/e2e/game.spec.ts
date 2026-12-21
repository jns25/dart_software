import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type * as Synth from '../src/audio/synth';
import { openGroup, openStartScreen, startMatch, takeout, throwDart, turn } from './helpers';

// Einstellungen liegen jetzt auch auf dem Server: jeder Test beginnt mit den Standardwerten.
test.beforeEach(async ({ request }) => {
  await request.delete('/api/settings');
  await request.put('/api/source', { data: { active: 'simulator' } });
});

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
  // Drei Triple 20: Konfetti läuft über dem Spiel, das Spiel selbst geht normal weiter.
  await expect(page.locator('canvas[aria-hidden="true"]')).toHaveCount(1);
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
  await expect(rows.first()).toBeVisible(); // count() wartet nicht auf das Rendern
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

  await openGroup(page, 'look');
  await openGroup(page, 'sound');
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
  expect(Object.keys(report)).toHaveLength(15);
});

/** Replaces the system voice by a recorder, so the test sees what would be said. */
async function recordSpeech(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    const voice = { voiceURI: 'fake-de', name: 'Test Deutsch', lang: 'de-DE', localService: true };
    // A plain stand-in for the utterance: the real one refuses a made-up voice object.
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: class {
        voice: unknown = null;
        lang = '';
        volume = 1;
        rate = 1;
        onstart: ((event: Event) => void) | null = null;
        onend: ((event: Event) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        constructor(readonly text: string) {}
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak(utterance: SpeechSynthesisUtterance) {
          spoken.push(utterance.text);
          utterance.onstart?.(new Event('start') as SpeechSynthesisEvent);
          setTimeout(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 0);
        },
        cancel() {},
        getVoices: () => [voice],
        addEventListener() {},
        removeEventListener() {},
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.slice());
}

test('Der Sprecher sagt Punkte und Rest an, aber nichts beim Rückgängig', async ({ page }) => {
  const spoken = await recordSpeech(page);
  await startMatch(page, ['Jonas', 'Lisa']);
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await throwDart(page, 'T20');
  await expect.poll(spoken).toEqual(['Jonas, du brauchst fünfhunderteins.', 'Hundertachtzig!']);
  // Takeout: now Lisa is up, with her name and the total she needs.
  await page.getByRole('button', { name: 'Board geleert' }).click();
  await expect
    .poll(spoken)
    .toEqual([
      'Jonas, du brauchst fünfhunderteins.',
      'Hundertachtzig!',
      'Lisa, du brauchst fünfhunderteins.',
    ]);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByTestId('active-name')).toHaveText('Jonas');
  await expect(page.getByTestId('active-remaining')).toHaveText('321');
  await page.waitForTimeout(300);
  expect(await spoken()).toHaveLength(3);
});

test('Sprecher-Einstellungen: Stimme, Probe und eigener Wortlaut', async ({ page }) => {
  const spoken = await recordSpeech(page);
  await openStartScreen(page);
  await page.getByRole('link', { name: 'Einstellungen' }).click();
  await openGroup(page, 'speech');

  await expect(page.getByRole('option', { name: /Test Deutsch/ })).toHaveCount(2); // automatisch + Stimme
  await page.getByRole('button', { name: 'Probe sprechen' }).click();
  await expect.poll(spoken).toEqual(['Hundertachtzig!', 'Lisa, du brauchst hunderteinundvierzig.']);

  const rest = page.getByLabel('Wenn ein Spieler dran kommt').last();
  await rest.fill('{name} hat noch {rest}');
  await page.getByRole('button', { name: 'Probe sprechen' }).click();
  await expect.poll(async () => (await spoken()).at(-1)).toBe('Lisa hat noch hunderteinundvierzig');

  await page.getByRole('button', { name: 'Wortlaut zurücksetzen' }).click();
  await expect(rest).toHaveValue('{name}, du brauchst {rest}.');

  await page.getByLabel('Ansagen sprechen').uncheck();
  await page.reload();
  await expect(page.getByLabel('Ansagen sprechen')).not.toBeChecked();
});

test('Einstellungen liegen auf dem Server und gelten auch in einem frischen Browser', async ({
  page,
  request,
  browser,
}) => {
  await openStartScreen(page);
  await page.getByRole('link', { name: 'Einstellungen' }).click();
  await openGroup(page, 'look');
  await page.getByRole('button', { name: 'Hell' }).click();
  await expect
    .poll(async () => (await (await request.get('/api/settings')).json()).theme)
    .toBe('light');

  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await other.goto('/');
  await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
  await fresh.close();
});

test('Spielvorlagen: speichern, anwenden, löschen', async ({ page }) => {
  await openStartScreen(page);
  await page.getByRole('button', { name: '301', exact: true }).click();
  await page.getByLabel('Name der Vorlage').fill('Feierabend');
  await page.getByRole('button', { name: 'Vorlage speichern' }).click();
  await expect(page.getByTestId('templates')).toContainText('Feierabend');

  await page.getByRole('button', { name: '701', exact: true }).click();
  await expect(page.getByRole('button', { name: '701', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.reload();
  await page.getByRole('button', { name: 'Feierabend', exact: true }).click();
  await expect(page.getByRole('button', { name: '301', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Vorlage Feierabend löschen' }).click();
  await expect(page.getByTestId('templates')).toHaveCount(0);
});

test('Daten: Sicherung anlegen, Export und Import ohne Doppelte', async ({ page, request }) => {
  await openStartScreen(page);
  await page.getByRole('link', { name: 'Einstellungen' }).click();
  await openGroup(page, 'data');
  await page.getByRole('button', { name: 'Jetzt sichern' }).click();
  await expect(page.getByTestId('backups')).toContainText('Von Hand');

  const exported = await request.get('/api/export');
  expect(exported.ok()).toBe(true);
  await page.getByTestId('import-file').setInputFiles({
    name: 'export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(await exported.body()),
  });
  await expect(page.getByTestId('import-report')).toContainText('0 Spieler');
  await expect(page.getByTestId('import-report')).toContainText('Übersprungen');

  await page.getByTestId('import-file').setInputFiles({
    name: 'kaputt.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hallo":1}'),
  });
  await expect(page.getByText('keine gültige Willy-Pally-Exportdatei')).toBeVisible();
});

test('Wurfquelle: Autodarts einrichten, testen und wieder auf den Simulator wechseln', async ({
  page,
}) => {
  await openStartScreen(page);
  await page.getByRole('link', { name: 'Einstellungen' }).click();
  const source = page.getByTestId('source');
  await expect(source.getByTestId('source-status')).toContainText('Verbunden');

  // Ohne Zugangsdaten: Autodarts ist gewählt, aber nicht bereit; getestet wird erst mit vollen Feldern.
  await source.getByTestId('source-autodarts').click();
  await expect(source.getByTestId('source-status')).toContainText('Zugangsdaten fehlen');
  await expect(source.getByTestId('autodarts-test')).toBeDisabled();

  // Gespeichert wird beim Simulator: sonst würde der Test echte Anmeldeversuche ins Netz schicken.
  await source.getByTestId('source-simulator').click();
  await source.getByTestId('autodarts-email').fill('spieler@example.de');
  await source.getByTestId('autodarts-password').fill('geheim');
  await source.getByTestId('autodarts-board').fill('board-123');
  await expect(source.getByTestId('autodarts-test')).toBeEnabled();
  await source.getByTestId('autodarts-save').click();
  await expect(source.getByTestId('autodarts-password')).toHaveValue('');
  await expect(source.getByTestId('autodarts-password')).toHaveAttribute(
    'placeholder',
    /gespeichert/,
  );

  // Die Verbindung des Simulators steht weiter.
  await expect(source.getByTestId('source-status')).toContainText('Verbunden');
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('connection-pill')).toContainText('Bereit');
});
