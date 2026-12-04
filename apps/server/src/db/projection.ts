import { reduce } from '@willy-pally/engine';
import type { MatchState } from '@willy-pally/engine';
import type { Database } from 'better-sqlite3';
import { SqliteEventStore } from './sqlite-event-store';

/**
 * Rewrites the `darts` rows of one match from its state. The table is only a projection of
 * `match_events` (PLAN.md §5), so replacing a match's rows loses nothing.
 */
export function projectDarts(db: Database, matchId: string, state: MatchState): void {
  const insert = db.prepare(
    `INSERT INTO darts (match_id, dart_id, set_no, leg_no, player_id, turn_no, round_no, dart_no,
       sector, ring, points, scored, counted, remaining_before, remaining_after, bust, checkout,
       source, was_corrected, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare('DELETE FROM darts WHERE match_id = ?').run(matchId);
    for (const turn of state.turns) {
      for (const dart of [...turn.darts, ...turn.extraDarts]) {
        insert.run(
          matchId,
          dart.id,
          turn.setNo,
          turn.legNo,
          turn.playerId,
          turn.index,
          turn.roundNo,
          dart.dartNo,
          dart.segment.sector,
          dart.segment.ring,
          dart.points,
          dart.scored,
          dart.counted ? 1 : 0,
          dart.remainingBefore,
          dart.remainingAfter,
          dart.bust ? 1 : 0,
          dart.checkout ? 1 : 0,
          dart.source,
          dart.corrected ? 1 : 0,
          dart.receivedAt ?? null,
        );
      }
    }
  })();
}

export interface RebuildReport {
  matches: number;
  darts: number;
  /** Matches whose events could not be read; their rows are left as they were. */
  failed: { matchId: string; error: string }[];
}

/** Rebuilds the whole projection from the event log. */
export function rebuildProjections(db: Database): RebuildReport {
  const store = new SqliteEventStore(db, 'rebuild');
  const ids = db.prepare('SELECT id FROM matches ORDER BY started_at').all() as { id: string }[];
  const report: RebuildReport = { matches: 0, darts: 0, failed: [] };
  for (const { id } of ids) {
    try {
      const events = store.list(id);
      if (events.length === 0) continue;
      projectDarts(db, id, reduce(events));
      report.matches += 1;
    } catch (error) {
      report.failed.push({
        matchId: id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  report.darts = (db.prepare('SELECT COUNT(*) AS n FROM darts').get() as { n: number }).n;
  return report;
}
