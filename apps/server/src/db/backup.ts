import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';

/** How many backups of each kind are kept (PLAN.md §6 no. 3). */
export const KEEP_BACKUPS = 30;

function two(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local calendar day, e.g. `2026-12-04`. */
export function dayStamp(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function timeStamp(date: Date): string {
  return `${dayStamp(date)}_${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

/** `<stem>.db`, or `<stem>-2.db` and so on when that name is taken (two backups in one second). */
function freeFile(dir: string, stem: string): string {
  let file = join(dir, `${stem}.db`);
  for (let n = 2; existsSync(file); n++) file = join(dir, `${stem}-${n}.db`);
  return file;
}

/** Consistent copy of the whole database (`VACUUM INTO`), safe while the database is in use. */
export function backupTo(db: Database, file: string): void {
  if (existsSync(file)) throw new Error(`Backup existiert schon: ${file}`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
}

function prune(dir: string, prefix: string, keep: number): void {
  const files = readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && name.endsWith('.db'))
    .sort()
    .reverse();
  for (const old of files.slice(keep)) rmSync(join(dir, old), { force: true });
}

/** Backup right before a migration touches the database. Returns the file. */
export function backupBeforeMigration(
  db: Database,
  dir: string,
  name: string,
  fromVersion: number,
  now: Date,
): string {
  mkdirSync(dir, { recursive: true });
  const file = freeFile(dir, `${name}-vor-migration-v${fromVersion}-${timeStamp(now)}`);
  backupTo(db, file);
  prune(dir, `${name}-vor-migration-`, KEEP_BACKUPS);
  return file;
}

/** One backup per day, made at the first start of the day. Returns the file or null if one exists. */
export function dailyBackup(db: Database, dir: string, name: string, now: Date): string | null {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}-taeglich-${dayStamp(now)}.db`);
  if (existsSync(file)) return null;
  backupTo(db, file);
  prune(dir, `${name}-taeglich-`, KEEP_BACKUPS);
  return file;
}

/** Backup on request (button in the settings). Never replaces an existing file. */
export function manualBackup(db: Database, dir: string, name: string, now: Date): string {
  mkdirSync(dir, { recursive: true });
  const file = freeFile(dir, `${name}-manuell-${timeStamp(now)}`);
  backupTo(db, file);
  prune(dir, `${name}-manuell-`, KEEP_BACKUPS);
  return file;
}

/** Backup right before an import adds data. */
export function backupBeforeImport(db: Database, dir: string, name: string, now: Date): string {
  mkdirSync(dir, { recursive: true });
  const file = freeFile(dir, `${name}-vor-import-${timeStamp(now)}`);
  backupTo(db, file);
  prune(dir, `${name}-vor-import-`, KEEP_BACKUPS);
  return file;
}

export interface BackupInfo {
  name: string;
  kind: 'daily' | 'migration' | 'manual' | 'import' | 'other';
  size: number;
  createdAt: string;
}

/** The backups with kind, size and time, newest first. */
export function describeBackups(dir: string, name: string): BackupInfo[] {
  return listBackups(dir, name).map((file) => {
    const stat = statSync(join(dir, file));
    const kind = file.includes('-taeglich-')
      ? 'daily'
      : file.includes('-vor-migration-')
        ? 'migration'
        : file.includes('-manuell-')
          ? 'manual'
          : file.includes('-vor-import-')
            ? 'import'
            : 'other';
    return { name: file, kind, size: stat.size, createdAt: stat.mtime.toISOString() };
  });
}

/** Backup files of this database, newest first. */
export function listBackups(dir: string, name: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.startsWith(`${name}-`) && file.endsWith('.db'))
    .sort()
    .reverse();
}
