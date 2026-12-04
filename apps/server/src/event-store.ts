import type { GameEvent, GameEventBody } from '@willy-pally/engine';

export type MatchStatus = 'running' | 'finished' | 'aborted';

export interface StoredMatch {
  id: string;
  startedAt: string;
  status: MatchStatus;
}

/**
 * Append-only event log per match (PLAN.md §5). `MemoryEventStore` is used by tests, the SQLite
 * implementation by the real server; callers cannot tell the difference.
 */
export interface EventStore {
  /** Adds an event; `seq` and `createdAt` are assigned here. */
  append(matchId: string, body: GameEventBody): GameEvent;
  list(matchId: string): GameEvent[];
  /** The newest match that has not ended, so a restart can pick up where it stopped. */
  latestRunning(): StoredMatch | null;
  /** Records how a match ended. `ranks` maps player id to final place. */
  setStatus(matchId: string, status: MatchStatus, ranks?: Record<string, number>): void;
}

export class MemoryEventStore implements EventStore {
  private readonly matches = new Map<string, GameEvent[]>();
  private readonly info = new Map<string, StoredMatch>();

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
    if (body.type === 'MatchCreated') {
      this.info.set(matchId, {
        id: matchId,
        startedAt: event.createdAt ?? this.now().toISOString(),
        status: 'running',
      });
    }
    return event;
  }

  list(matchId: string): GameEvent[] {
    return [...(this.matches.get(matchId) ?? [])];
  }

  latestRunning(): StoredMatch | null {
    const running = [...this.info.values()].filter((m) => m.status === 'running');
    return running[running.length - 1] ?? null;
  }

  setStatus(matchId: string, status: MatchStatus): void {
    const match = this.info.get(matchId);
    if (match) this.info.set(matchId, { ...match, status });
  }
}
