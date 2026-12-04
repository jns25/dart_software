import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const PLAYER_COLORS = [
  '#3b82f6',
  '#f59e0b',
  '#10b981',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#84cc16',
  '#06b6d4',
  '#a855f7',
  '#eab308',
] as const;

export interface Player {
  id: string;
  name: string;
  /** How the announcer pronounces the name. */
  callName: string;
  color: string;
  createdAt: string;
  /** Archived players disappear from the selection but keep their statistics. Never hard-deleted. */
  archivedAt: string | null;
}

export const newPlayerSchema = z.object({
  name: z.string().trim().min(1).max(40),
  callName: z.string().trim().min(1).max(40).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

export const playerPatchSchema = newPlayerSchema.partial();

export type NewPlayer = z.infer<typeof newPlayerSchema>;
export type PlayerPatch = z.infer<typeof playerPatchSchema>;

/** In-memory player list (stand-in until the database arrives, see `EventStore`). */
export class PlayerRegistry {
  private readonly players = new Map<string, Player>();

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = randomUUID,
  ) {}

  list(includeArchived = true): Player[] {
    return [...this.players.values()].filter((p) => includeArchived || p.archivedAt === null);
  }

  get(id: string): Player | undefined {
    return this.players.get(id);
  }

  create(input: NewPlayer): Player {
    const player: Player = {
      id: this.newId(),
      name: input.name,
      callName: input.callName ?? input.name,
      color: input.color ?? PLAYER_COLORS[this.players.size % PLAYER_COLORS.length]!,
      createdAt: this.now().toISOString(),
      archivedAt: null,
    };
    this.players.set(player.id, player);
    return player;
  }

  /** Returns undefined for an unknown id. */
  update(id: string, patch: PlayerPatch): Player | undefined {
    const player = this.players.get(id);
    if (!player) return undefined;
    // If only the name changes and the call name still mirrors it, keep them in sync.
    const followName =
      patch.name !== undefined && patch.callName === undefined && player.callName === player.name;
    const updated: Player = {
      ...player,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.callName !== undefined ? { callName: patch.callName } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
    };
    if (followName) updated.callName = updated.name;
    this.players.set(id, updated);
    return updated;
  }

  setArchived(id: string, archived: boolean): Player | undefined {
    const player = this.players.get(id);
    if (!player) return undefined;
    const updated: Player = { ...player, archivedAt: archived ? this.now().toISOString() : null };
    this.players.set(id, updated);
    return updated;
  }
}
