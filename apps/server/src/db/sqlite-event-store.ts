import { gameEventSchema } from '@willy-pally/engine';
import type { GameEvent, GameEventBody } from '@willy-pally/engine';
import type { Database } from 'better-sqlite3';
import type { EventStore, MatchStatus, StoredMatch } from '../event-store';

interface EventRow {
  seq: number;
  type: string;
  payload_json: string;
  created_at: string;
}

/**
 * Event log in SQLite. Events are only ever inserted; the table itself refuses updates and deletes.
 * The `matches` and `match_players` rows are created together with the `MatchCreated` event.
 */
export class SqliteEventStore implements EventStore {
  constructor(
    private readonly db: Database,
    private readonly appVersion: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  append(matchId: string, body: GameEventBody): GameEvent {
    const createdAt = this.now().toISOString();
    const { type, ...rest } = body;
    const insert = this.db.transaction((): number => {
      if (body.type === 'MatchCreated') {
        this.db
          .prepare(
            `INSERT INTO matches (id, config_json, status, started_at, app_version)
             VALUES (?, ?, 'running', ?, ?)`,
          )
          .run(matchId, JSON.stringify(body.config), createdAt, this.appVersion);
        const seat = this.db.prepare(
          'INSERT INTO match_players (match_id, player_id, seat) VALUES (?, ?, ?)',
        );
        body.players.forEach((player, index) => seat.run(matchId, player.id, index));
      }
      const last = this.db
        .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM match_events WHERE match_id = ?')
        .get(matchId) as { seq: number };
      const seq = last.seq + 1;
      this.db
        .prepare(
          'INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(matchId, seq, type, JSON.stringify(rest), createdAt);
      return seq;
    });
    const seq = insert();
    return { ...body, seq, createdAt } as GameEvent;
  }

  list(matchId: string): GameEvent[] {
    const rows = this.db
      .prepare(
        'SELECT seq, type, payload_json, created_at FROM match_events WHERE match_id = ? ORDER BY seq',
      )
      .all(matchId) as EventRow[];
    return rows.map((row) => {
      const parsed = gameEventSchema.safeParse({
        ...(JSON.parse(row.payload_json) as object),
        type: row.type,
        seq: row.seq,
        createdAt: row.created_at,
      });
      if (!parsed.success) {
        throw new Error(
          `Ereignis ${row.seq} (${row.type}) des Spiels ${matchId} ist nicht lesbar: ${parsed.error.message}`,
        );
      }
      return parsed.data;
    });
  }

  latestRunning(): StoredMatch | null {
    const row = this.db
      .prepare(
        `SELECT id, started_at, status FROM matches WHERE status = 'running'
         ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      )
      .get() as { id: string; started_at: string; status: MatchStatus } | undefined;
    return row ? { id: row.id, startedAt: row.started_at, status: row.status } : null;
  }

  setStatus(matchId: string, status: MatchStatus, ranks: Record<string, number> = {}): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE matches SET status = ?, ended_at = CASE WHEN ? = 'running' THEN NULL ELSE ? END
           WHERE id = ?`,
        )
        .run(status, status, this.now().toISOString(), matchId);
      const rank = this.db.prepare(
        'UPDATE match_players SET final_rank = ? WHERE match_id = ? AND player_id = ?',
      );
      for (const [playerId, place] of Object.entries(ranks)) rank.run(place, matchId, playerId);
    })();
  }
}
