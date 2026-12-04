import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AutodartsCredentials } from './sources/autodarts-cloud';

export type SourceKind = 'simulator' | 'autodarts';

const credentialsSchema = z.object({
  email: z.string().trim().min(1),
  password: z.string().min(1),
  boardId: z.string().trim().min(1),
});
const choiceSchema = z.object({ source: z.enum(['simulator', 'autodarts']) });

/** Files in the data folder. The login stays out of the database, so exports never carry the password. */
export const CREDENTIALS_FILE = 'autodarts.json';
export const CHOICE_FILE = 'wurfquelle.json';

function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

/** Writes via a temporary file so a crash never leaves half a file behind. */
function writeJson(dir: string, name: string, value: unknown): void {
  mkdirSync(dir, { recursive: true });
  const target = join(dir, name);
  const temp = `${target}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  renameSync(temp, target);
}

/** The stored login, or null when there is none (or the file is unreadable). */
export function readStoredCredentials(dir: string): AutodartsCredentials | null {
  const parsed = credentialsSchema.safeParse(readJson(join(dir, CREDENTIALS_FILE)));
  return parsed.success ? parsed.data : null;
}

export function saveCredentials(dir: string, credentials: AutodartsCredentials): void {
  writeJson(dir, CREDENTIALS_FILE, credentials);
}

export function deleteCredentials(dir: string): void {
  rmSync(join(dir, CREDENTIALS_FILE), { force: true });
}

/** The source chosen in the settings, or null when nothing was chosen yet. */
export function readSourceChoice(dir: string): SourceKind | null {
  const parsed = choiceSchema.safeParse(readJson(join(dir, CHOICE_FILE)));
  return parsed.success ? parsed.data.source : null;
}

export function saveSourceChoice(dir: string, source: SourceKind): void {
  writeJson(dir, CHOICE_FILE, { source });
}

/** Login from the environment variables, which win over the file. */
export function credentialsFromEnv(
  env: Record<string, string | undefined> = process.env,
): AutodartsCredentials | null {
  if (env.WP_AUTODARTS_EMAIL && env.WP_AUTODARTS_PASSWORD && env.WP_AUTODARTS_BOARD_ID) {
    return {
      email: env.WP_AUTODARTS_EMAIL,
      password: env.WP_AUTODARTS_PASSWORD,
      boardId: env.WP_AUTODARTS_BOARD_ID,
    };
  }
  return null;
}
