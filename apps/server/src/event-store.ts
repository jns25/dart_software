import type { GameEvent, GameEventBody } from '@willy-pally/engine';

/**
 * Append-only event log per match. The in-memory implementation is a stand-in: Phase 2b swaps it for
 * SQLite (PLAN.md §5/§6) without touching the callers.
 */
export interface EventStore {
  append(matchId: string, body: GameEventBody): GameEvent;
  list(matchId: string): GameEvent[];
}

export class MemoryEventStore implements EventStore {
  private readonly matches = new Map<string, GameEvent[]>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  append(matchId: string, body: GameEventBody): GameEvent {
    const log = this.matches.get(matchId) ?? [];
    const event = {
      ...body,
      seq: log.length + 1,
      createdAt: this.now().toISOString(),
    } as GameEvent;
    log.push(event);
    this.matches.set(matchId, log);
    return event;
  }

  list(matchId: string): GameEvent[] {
    return [...(this.matches.get(matchId) ?? [])];
  }
}
