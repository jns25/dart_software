import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  /** Interface to listen on. Localhost by default; set 0.0.0.0 to reach it from a phone/tablet. */
  WP_HOST: z.string().min(1).default('127.0.0.1'),
  WP_PORT: z.coerce.number().int().min(1).max(65535).default(4410),
  /**
   * The source at the first start; afterwards the settings screen decides. Setting it to `simulator`
   * explicitly is the development mode: it also keeps its data in a database of its own.
   */
  WP_SOURCE: z.enum(['simulator', 'autodarts']).optional(),
  /** Create a few demo players when the player list is empty (simulator mode only). */
  WP_SEED_PLAYERS: z
    .enum(['0', '1'])
    .default('1')
    .transform((v) => v === '1'),
});

export interface ServerConfig {
  host: string;
  port: number;
  source: 'simulator' | 'autodarts';
  /** Development mode (`WP_SOURCE=simulator`): practice data lives in `willy-simulator.db`. */
  devData: boolean;
  seedPlayers: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  return {
    host: parsed.WP_HOST,
    port: parsed.WP_PORT,
    source: parsed.WP_SOURCE ?? 'autodarts',
    devData: parsed.WP_SOURCE === 'simulator',
    seedPlayers: parsed.WP_SEED_PLAYERS,
  };
}

/**
 * Where Willy Pally keeps its data (PLAN.md §6): outside the program folder so updates never touch it.
 * `WP_DATA_DIR` overrides the platform default (%APPDATA%\WillyPally or ~/.local/share/willy-pally).
 */
export function defaultDataDir(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  if (env.WP_DATA_DIR) return env.WP_DATA_DIR;
  if (platform === 'win32')
    return join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'WillyPally');
  return join(env.XDG_DATA_HOME ?? join(home, '.local', 'share'), 'willy-pally');
}
