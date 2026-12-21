import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Opens the app and makes sure no match is running, so every test starts on the start screen. */
export async function openStartScreen(page: Page): Promise<void> {
  await page.goto('/');
  const entry = page.getByRole('button', { name: /^(Spiel starten|Spiel beenden)$/ }).first();
  await entry.waitFor();
  if ((await entry.textContent()) === 'Spiel beenden') {
    await entry.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Spiel beenden' }).click();
  }
  await expect(page.getByTestId('start')).toBeVisible();
}

/** Puts the named players in the lineup in this order and starts the match. */
export async function startMatch(page: Page, names: string[]): Promise<void> {
  await openStartScreen(page);
  for (const name of names) {
    await page.getByTestId('pool').getByRole('button', { name, exact: true }).click();
  }
  await page.getByTestId('start').click();
  await expect(page.getByTestId('active-name')).toHaveText(names[0] as string);
}

/** Types a dart into the simulator ("T20", "D12", "25", "Bull", "Miss"). */
export async function throwDart(page: Page, label: string): Promise<void> {
  const input = page.getByLabel('Dart tippen');
  await input.fill(label);
  await input.press('Enter');
}

export async function takeout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Board geleert' }).click();
}

/** One full turn: the darts, then the board is emptied. */
export async function turn(page: Page, darts: string[]): Promise<void> {
  for (const dart of darts) await throwDart(page, dart);
  await takeout(page);
}

/** Opens a folding group of the settings screen (id: source, look, sound, speech, data) if it is shut. */
export async function openGroup(page: Page, id: string): Promise<void> {
  const head = page.getByTestId(`group-${id}`).locator('button[aria-expanded]');
  if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
}
