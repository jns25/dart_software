import { segmentSchema, x01ConfigSchema } from '@willy-pally/engine';
import type { CheckoutDisplay, MatchState } from '@willy-pally/engine';
import { z } from 'zod';
import type { ConnectionView } from './connection';
import type { Player } from './players';

/** Browser → server commands (PLAN.md §7). Every command may carry an `id` that is echoed in the reply. */
const id = { id: z.string().max(64).optional() };

export const commandSchema = z.discriminatedUnion('type', [
  z.object({
    ...id,
    type: z.literal('createMatch'),
    /** Throwing order = order of this list. */
    playerIds: z.array(z.string()).min(1).max(100),
    config: x01ConfigSchema.default(() => x01ConfigSchema.parse({})),
  }),
  z.object({ ...id, type: z.literal('abortMatch') }),
  z.object({ ...id, type: z.literal('undo') }),
  z.object({ ...id, type: z.literal('nextPlayer') }),
  z.object({
    ...id,
    type: z.literal('addDart'),
    segment: segmentSchema,
    afterSeq: z.number().int().nullable().default(null),
  }),
  z.object({
    ...id,
    type: z.literal('correctDart'),
    dartId: z.number().int(),
    segment: segmentSchema,
  }),
  z.object({ ...id, type: z.literal('removeDart'), dartId: z.number().int() }),
  // Simulator input (development): rejected while a real source is active.
  z.object({ ...id, type: z.literal('simThrow'), segment: segmentSchema }),
  z.object({
    ...id,
    type: z.literal('simThrowAt'),
    x: z.number().min(-400).max(400),
    y: z.number().min(-400).max(400),
  }),
  z.object({ ...id, type: z.literal('simRandom'), sigma: z.number().min(0).max(200).optional() }),
  z.object({ ...id, type: z.literal('simTakeout') }),
]);

export type Command = z.infer<typeof commandSchema>;

export interface MatchView {
  id: string;
  startedAt: string;
  eventCount: number;
  state: MatchState;
  /** Data for the checkout bar of the active player. */
  checkout: CheckoutDisplay;
  /** `seq` an Undo would take back, or null. */
  undoTarget: number | null;
}

export interface Snapshot {
  /** Increases with every change; lets clients drop stale messages. */
  version: number;
  players: Player[];
  connection: ConnectionView;
  /** The simulator accepts `sim*` commands. */
  simulator: boolean;
  match: MatchView | null;
}

/** Server → browser messages. */
export type ServerMessage =
  | { type: 'state'; snapshot: Snapshot }
  | { type: 'ack'; id: string }
  | { type: 'error'; id?: string; code: string; message: string };
