import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';

/** A migration the app does not accept (changed, missing or misnumbered). The server must not start. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export interface Migration {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

const FILE_RE = /^(\d{4})_[a-z0-9_-]+\.sql$/i;

/** SHA-256 of the file with unified line endings, so Windows checkouts hash like Linux ones. */
export function checksumOf(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

/**
 * Reads `NNNN_name.sql` from `dir` and checks them against `checksums.json` (PLAN.md §6 no. 2): numbers
 * start at 1 without gaps, and every file's hash must match the recorded one. A changed old migration
 * therefore stops the server instead of silently forking the schema.
 */
export function loadMigrations(dir: string): Migration[] {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const recorded = JSON.parse(readFileSync(join(dir, 'checksums.json'), 'utf8')) as Record<
    string,
    string
  >;
  const migrations = names.map((name, index): Migration => {
    const match = FILE_RE.exec(name);
    if (!match) throw new MigrationError(`Ungültiger Migrationsname: ${name}`);
    const version = Number(match[1]);
    if (version !== index + 1) {
      throw new MigrationError(
        `Migrationen müssen lückenlos ab 0001 nummeriert sein (bei ${name})`,
      );
    }
    const sql = readFileSync(join(dir, name), 'utf8');
    const checksum = checksumOf(sql);
    if (recorded[name] === undefined) {
      throw new MigrationError(`Für ${name} fehlt die Prüfsumme in checksums.json`);
    }
    if (recorded[name] !== checksum) {
      throw new MigrationError(
        `Die Migration ${name} wurde nachträglich geändert. Bestehende Migrationen sind tabu; Änderungen gehören in eine neue Migration.`,
      );
    }
    return { version, name, sql, checksum };
  });
  for (const name of Object.keys(recorded)) {
    if (!names.includes(name)) {
      throw new MigrationError(`Die Migration ${name} steht in checksums.json, die Datei fehlt`);
    }
  }
  return migrations;
}

/** Schema version stored in the database; 0 for a database without any tables yet. */
export function currentVersion(db: Database): number {
  const hasMeta = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get();
  if (!hasMeta) return 0;
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as
    { value: string } | undefined;
  return row ? Number(row.value) : 0;
}

/** Applied migrations must still match the files they came from. */
export function verifyApplied(db: Database, migrations: readonly Migration[]): void {
  if (currentVersion(db) === 0) return;
  const rows = db.prepare('SELECT version, name, checksum FROM schema_migrations').all() as Array<{
    version: number;
    name: string;
    checksum: string;
  }>;
  for (const row of rows) {
    const migration = migrations.find((m) => m.version === row.version);
    if (migration && migration.checksum !== row.checksum) {
      throw new MigrationError(
        `Die Migration ${row.name} unterscheidet sich von der, die auf diese Datenbank angewendet wurde.`,
      );
    }
  }
}

/**
 * Applies all migrations above the stored version, each in its own transaction together with the
 * version bump. Returns the versions that were applied. A failing migration rolls back completely.
 */
export function applyMigrations(
  db: Database,
  migrations: readonly Migration[],
  now: () => Date = () => new Date(),
): number[] {
  const applied: number[] = [];
  for (const migration of migrations.filter((m) => m.version > currentVersion(db))) {
    db.transaction(() => {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
      ).run(migration.version, migration.name, migration.checksum, now().toISOString());
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(
        String(migration.version),
      );
    })();
    applied.push(migration.version);
  }
  return applied;
}
