import type { Database } from 'better-sqlite3';
import type { Player, PlayerRepository } from '../players';

interface PlayerRow {
  id: string;
  name: string;
  call_name: string;
  color: string;
  created_at: string;
  archived_at: string | null;
}

function toPlayer(row: PlayerRow): Player {
  return {
    id: row.id,
    name: row.name,
    callName: row.call_name,
    color: row.color,
    createdAt: row.created_at,
    archivedAt: row.archived_at,
  };
}

const COLUMNS = 'id, name, call_name, color, created_at, archived_at';

/** Players in SQLite. There is no delete: players are archived so their statistics stay intact. */
export class SqlitePlayerRepository implements PlayerRepository {
  constructor(private readonly db: Database) {}

  all(): Player[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM players ORDER BY created_at, rowid`)
      .all() as PlayerRow[];
    return rows.map(toPlayer);
  }

  get(id: string): Player | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM players WHERE id = ?`).get(id) as
      PlayerRow | undefined;
    return row ? toPlayer(row) : undefined;
  }

  insert(player: Player): void {
    this.db
      .prepare(`INSERT INTO players (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(
        player.id,
        player.name,
        player.callName,
        player.color,
        player.createdAt,
        player.archivedAt,
      );
  }

  save(player: Player): void {
    this.db
      .prepare(
        'UPDATE players SET name = ?, call_name = ?, color = ?, archived_at = ? WHERE id = ?',
      )
      .run(player.name, player.callName, player.color, player.archivedAt, player.id);
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM players').get() as { n: number }).n;
  }
}
