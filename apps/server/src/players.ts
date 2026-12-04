import { randomUUID } from 'node:crypto';
import type { Player } from '@willy-pally/protocol';
import { z } from 'zod';

export type { Player };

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

/** Where players are kept: memory in tests, SQLite in the real server. */
export interface PlayerRepository {
  /** In creation order. */
  all(): Player[];
  get(id: string): Player | undefined;
  insert(player: Player): void;
  save(player: Player): void;
  count(): number;
}

export class MemoryPlayerRepository implements PlayerRepository {
  private readonly players = new Map<string, Player>();

  all(): Player[] {
    return [...this.players.values()];
  }
  get(id: string): Player | undefined {
    return this.players.get(id);
  }
  insert(player: Player): void {
    this.players.set(player.id, player);
  }
  save(player: Player): void {
    this.players.set(player.id, player);
  }
  count(): number {
    return this.players.size;
  }
}

/** The player list. Players are never deleted, only archived (their statistics hang on them). */
export class PlayerRegistry {
  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly newId: () => string = randomUUID,
    private readonly repository: PlayerRepository = new MemoryPlayerRepository(),
  ) {}

  list(includeArchived = true): Player[] {
    return this.repository.all().filter((p) => includeArchived || p.archivedAt === null);
  }

  get(id: string): Player | undefined {
    return this.repository.get(id);
  }

  create(input: NewPlayer): Player {
    const player: Player = {
      id: this.newId(),
      name: input.name,
      callName: input.callName ?? input.name,
      color: input.color ?? PLAYER_COLORS[this.repository.count() % PLAYER_COLORS.length]!,
      createdAt: this.now().toISOString(),
      archivedAt: null,
    };
    this.repository.insert(player);
    return player;
  }

  /** Returns undefined for an unknown id. */
  update(id: string, patch: PlayerPatch): Player | undefined {
    const player = this.repository.get(id);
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
    this.repository.save(updated);
    return updated;
  }

  setArchived(id: string, archived: boolean): Player | undefined {
    const player = this.repository.get(id);
    if (!player) return undefined;
    const updated: Player = { ...player, archivedAt: archived ? this.now().toISOString() : null };
    this.repository.save(updated);
    return updated;
  }
}
