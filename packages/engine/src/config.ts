import { z } from 'zod';

export const IN_RULES = ['straight', 'double', 'master'] as const;
export const OUT_RULES = ['single', 'double', 'master'] as const;
export const START_ORDERS = ['fixed', 'random', 'loser-starts', 'rotate'] as const;

export type InRule = (typeof IN_RULES)[number];
export type OutRule = (typeof OUT_RULES)[number];
export type StartOrder = (typeof START_ORDERS)[number];

const score = z.number().int().min(2).max(9999);

/**
 * X01 match settings (PLAN.md §3.3). All fields have defaults, so `x01ConfigSchema.parse({})`
 * yields a standard 501 Double-Out leg.
 */
export const x01ConfigSchema = z.object({
  startScore: score.default(501),
  inRule: z.enum(IN_RULES).default('straight'),
  outRule: z.enum(OUT_RULES).default('double'),
  /** First to N legs (per set when sets are enabled). */
  legsToWin: z.number().int().min(1).default(1),
  /** First to N sets; null = no sets. */
  setsToWin: z.number().int().min(1).nullable().default(null),
  /** After the winner finishes, the remaining players play on for the next places. */
  continuePlaying: z.boolean().default(false),
  /** After N rounds the lowest remaining score wins; null = no limit. */
  roundLimit: z.number().int().min(1).nullable().default(null),
  startOrder: z.enum(START_ORDERS).default('fixed'),
  /** Seed for the deterministic "random" start order. */
  seed: z.number().int().default(0),
});

export type X01Config = z.infer<typeof x01ConfigSchema>;
export type X01ConfigInput = z.input<typeof x01ConfigSchema>;

export const playerInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Handicap: individual start score for this player. */
  startScore: score.optional(),
});

export type PlayerInfo = z.infer<typeof playerInfoSchema>;
