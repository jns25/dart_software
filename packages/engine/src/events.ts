import { z } from 'zod';
import { playerInfoSchema, x01ConfigSchema } from './config';
import { segmentSchema } from './segment';

/**
 * Persisted match events (append-only). Only facts that originate outside the engine are events.
 * Everything the rules derive from them (turn end by three darts/bust/checkout, leg/set/match
 * result, placements) is recomputed by `reduce` and shows up in `MatchState.derived`.
 * That way a corrected dart can change all following results without rewriting history.
 */

const envelope = {
  /** Strictly increasing within a match; also serves as dart id. */
  seq: z.number().int().min(1),
  createdAt: z.string().optional(),
};

export const dartSourceSchema = z.enum(['autodarts', 'manual', 'simulator']);
export type DartSource = z.infer<typeof dartSourceSchema>;

const coordsSchema = z.object({ x: z.number(), y: z.number() });

export const matchCreatedSchema = z.object({
  ...envelope,
  type: z.literal('MatchCreated'),
  config: x01ConfigSchema,
  players: z.array(playerInfoSchema).min(1),
});

export const dartThrownSchema = z.object({
  ...envelope,
  type: z.literal('DartThrown'),
  segment: segmentSchema,
  source: dartSourceSchema,
  coords: coordsSchema.optional(),
  receivedAt: z.string().optional(),
});

/** Insert a dart (bounce-out, undetected dart) right after the event `afterSeq`; null = at the end. */
export const dartAddedSchema = z.object({
  ...envelope,
  type: z.literal('DartAdded'),
  segment: segmentSchema,
  source: dartSourceSchema,
  afterSeq: z.number().int().nullable(),
});

export const dartCorrectedSchema = z.object({
  ...envelope,
  type: z.literal('DartCorrected'),
  /** `seq` of the DartThrown/DartAdded event. */
  dartId: z.number().int(),
  segment: segmentSchema,
});

export const dartRemovedSchema = z.object({
  ...envelope,
  type: z.literal('DartRemoved'),
  dartId: z.number().int(),
});

/** The board was emptied (takeout). Advances to the next player if the current turn has darts. */
export const boardClearedSchema = z.object({
  ...envelope,
  type: z.literal('BoardCleared'),
});

/** The turn was ended by hand ("Nächster Spieler") or by the auto-switch timeout. */
export const turnEndedSchema = z.object({
  ...envelope,
  type: z.literal('TurnEnded'),
  reason: z.enum(['manual', 'timeout']),
});

/** Voids an earlier event. Undo = new event, the old one stays in the log. */
export const undoSchema = z.object({
  ...envelope,
  type: z.literal('Undo'),
  targetSeq: z.number().int(),
});

export const matchAbortedSchema = z.object({
  ...envelope,
  type: z.literal('MatchAborted'),
});

export const gameEventSchema = z.discriminatedUnion('type', [
  matchCreatedSchema,
  dartThrownSchema,
  dartAddedSchema,
  dartCorrectedSchema,
  dartRemovedSchema,
  boardClearedSchema,
  turnEndedSchema,
  undoSchema,
  matchAbortedSchema,
]);

export type GameEvent = z.infer<typeof gameEventSchema>;
export type GameEventType = GameEvent['type'];

/** Event as produced by a command, before the store assigns `seq`. */
export type GameEventBody = GameEvent extends infer E
  ? E extends GameEvent
    ? Omit<E, 'seq' | 'createdAt'>
    : never
  : never;
