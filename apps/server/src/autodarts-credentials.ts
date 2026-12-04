import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AutodartsCredentials } from './sources/autodarts-cloud';

const fileSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
  boardId: z.string().min(1),
});

/** Name of the file in the data folder that holds the Autodarts login. */
export const CREDENTIALS_FILE = 'autodarts.json';

/**
 * The Autodarts login comes from `autodarts.json` in the data folder or from the variables
 * `WP_AUTODARTS_EMAIL`, `WP_AUTODARTS_PASSWORD` and `WP_AUTODARTS_BOARD_ID`. It is never stored in the
 * database, so exports and backups do not carry the password.
 */
export function loadCredentials(
  dataDir: string,
  env: Record<string, string | undefined> = process.env,
): AutodartsCredentials {
  if (env.WP_AUTODARTS_EMAIL && env.WP_AUTODARTS_PASSWORD && env.WP_AUTODARTS_BOARD_ID) {
    return {
      email: env.WP_AUTODARTS_EMAIL,
      password: env.WP_AUTODARTS_PASSWORD,
      boardId: env.WP_AUTODARTS_BOARD_ID,
    };
  }
  const file = join(dataDir, CREDENTIALS_FILE);
  if (!existsSync(file)) {
    throw new Error(
      `Keine Autodarts-Zugangsdaten gefunden. Lege ${file} an, Inhalt: {"email": "…", "password": "…", "boardId": "…"} (Board-ID: play.autodarts.io → Meine Boards).`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} ist keine gültige JSON-Datei.`);
  }
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${file} braucht die Felder email, password und boardId.`);
  }
  return parsed.data;
}
