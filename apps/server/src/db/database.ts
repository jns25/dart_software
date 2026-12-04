import BetterSqlite3 from 'better-sqlite3';
import type { Database } from 'better-sqlite3';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { backupBeforeMigration, dailyBackup } from './backup';
import {
  applyMigrations,
  currentVersion,
  loadMigrations,
  MigrationError,
  verifyApplied,
} from './migrations';

export interface OpenOptions {
  /** Data folder (PLAN.md §6); the database and `backups/` live in it. `:memory:` for tests. */
  dir: string;
  /** File name without extension: `willy`, or `willy-simulator` for development data. */
  name: string;
  migrationsDir: string;
  appVersion: string;
  now?: () => Date;
}

export interface Storage {
  db: Database;
  /** File name without extension, e.g. `willy`. */
  name: string;
  /** Folder of the backups; null for an in-memory database. */
  backupDir: string | null;
  /** The database is newer than this app: it was opened read-only and nothing is changed. */
  readOnly: boolean;
  /** Message for the user when `readOnly`. */
  notice: string | null;
  /** What happened while opening, for the log. */
  report: {
    created: boolean;
    from: number;
    to: number;
    migrationBackup: string | null;
    dailyBackup: string | null;
  };
}

export const IN_MEMORY = ':memory:';

/**
 * Opens (or creates) the database and brings it up to date, following PLAN.md §6:
 * newer than the app → read-only with a notice; older → backup, then forward-only migrations;
 * and one backup per day at the first start.
 */
export function openStorage(options: OpenOptions): Storage {
  const now = options.now ?? (() => new Date());
  const migrations = loadMigrations(options.migrationsDir);
  const latest = migrations.length;
  const inMemory = options.dir === IN_MEMORY;
  const file = inMemory ? IN_MEMORY : join(options.dir, `${options.name}.db`);
  const backupDir = join(options.dir, 'backups');
  if (!inMemory) mkdirSync(options.dir, { recursive: true });

  const existed = inMemory ? false : existsSync(file);

  // Look first, without writing: is this database from a newer version of the app?
  if (existed) {
    const probe = new BetterSqlite3(file, { readonly: true });
    const version = currentVersion(probe);
    probe.close();
    if (version > latest) {
      const db = new BetterSqlite3(file, { readonly: true });
      return {
        db,
        name: options.name,
        backupDir: join(options.dir, 'backups'),
        readOnly: true,
        notice: `Die Datenbank stammt aus einer neueren Version von Willy Pally (Stand ${version}, diese Version kennt ${latest}). Zum Schutz der Daten wird nur gelesen. Bitte Willy Pally aktualisieren.`,
        report: {
          created: false,
          from: version,
          to: version,
          migrationBackup: null,
          dailyBackup: null,
        },
      };
    }
  }

  const db = new BetterSqlite3(file);
  try {
    if (!inMemory) db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    verifyApplied(db, migrations);

    const from = currentVersion(db);
    let migrationBackup: string | null = null;
    if (from < latest) {
      // Never touch existing data without a safety copy first.
      if (from > 0 && !inMemory) {
        migrationBackup = backupBeforeMigration(db, backupDir, options.name, from, now());
      }
      try {
        applyMigrations(db, migrations, now);
      } catch (error) {
        const hint = migrationBackup ? ` Die Sicherung liegt unter ${migrationBackup}.` : '';
        throw new MigrationError(
          `Die Migration der Datenbank ist fehlgeschlagen und wurde zurückgerollt.${hint} ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_app_version', ?)").run(
      options.appVersion,
    );

    const daily = inMemory || !existed ? null : dailyBackup(db, backupDir, options.name, now());
    return {
      db,
      name: options.name,
      backupDir: inMemory ? null : backupDir,
      readOnly: false,
      notice: null,
      report: {
        created: !existed,
        from,
        to: currentVersion(db),
        migrationBackup,
        dailyBackup: daily,
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
