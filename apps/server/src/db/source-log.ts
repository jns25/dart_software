import type { Database } from 'better-sqlite3';

/** Days the raw messages of a throw source are kept (PLAN.md §5). */
export const SOURCE_LOG_DAYS = 14;

/** Raw messages from the throw source, for finding out what the board really sent. */
export class SourceLog {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  record(source: string, message: unknown): void {
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    this.db
      .prepare('INSERT INTO source_log (received_at, source, message) VALUES (?, ?, ?)')
      .run(this.now().toISOString(), source, text);
  }

  /** Newest first. */
  recent(limit = 100): { id: number; receivedAt: string; source: string; message: string }[] {
    const rows = this.db
      .prepare('SELECT id, received_at, source, message FROM source_log ORDER BY id DESC LIMIT ?')
      .all(limit) as { id: number; received_at: string; source: string; message: string }[];
    return rows.map((r) => ({
      id: r.id,
      receivedAt: r.received_at,
      source: r.source,
      message: r.message,
    }));
  }

  /** Drops entries older than the retention time; returns how many. */
  prune(): number {
    const cutoff = new Date(this.now().getTime() - SOURCE_LOG_DAYS * 86_400_000).toISOString();
    return this.db.prepare('DELETE FROM source_log WHERE received_at < ?').run(cutoff).changes;
  }
}
