import { z } from 'zod';

const envSchema = z.object({
  /** Interface to listen on. Localhost by default; set 0.0.0.0 to reach it from a phone/tablet. */
  WP_HOST: z.string().min(1).default('127.0.0.1'),
  WP_PORT: z.coerce.number().int().min(1).max(65535).default(4410),
  /** Where darts come from. Only `simulator` exists so far. */
  WP_SOURCE: z.enum(['simulator', 'darts-caller']).default('simulator'),
  /** Create a few demo players when the player list is empty (simulator mode only). */
  WP_SEED_PLAYERS: z
    .enum(['0', '1'])
    .default('1')
    .transform((v) => v === '1'),
});

export interface ServerConfig {
  host: string;
  port: number;
  source: 'simulator' | 'darts-caller';
  seedPlayers: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = envSchema.parse(env);
  return {
    host: parsed.WP_HOST,
    port: parsed.WP_PORT,
    source: parsed.WP_SOURCE,
    seedPlayers: parsed.WP_SEED_PLAYERS,
  };
}
