/**
 * Records the checksum of every migration that has none yet in `migrations/checksums.json`.
 * Existing entries are never changed: if a recorded migration differs, this stops with an error.
 *
 *   pnpm --filter @willy-pally/server db:checksums
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checksumOf } from '../src/db/migrations';

const dir = resolve(import.meta.dirname, '../migrations');
const file = join(dir, 'checksums.json');
let recorded: Record<string, string> = {};
try {
  recorded = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
} catch {
  /* first run */
}

const next = { ...recorded };
let added = 0;
for (const name of readdirSync(dir)
  .filter((n) => n.endsWith('.sql'))
  .sort()) {
  const checksum = checksumOf(readFileSync(join(dir, name), 'utf8'));
  if (recorded[name] === undefined) {
    next[name] = checksum;
    added += 1;
    console.log(`neu: ${name}`);
  } else if (recorded[name] !== checksum) {
    console.error(`${name} wurde geändert. Bestehende Migrationen sind tabu, bitte zurücksetzen.`);
    process.exit(1);
  }
}
writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
console.log(added === 0 ? 'Nichts zu ergänzen.' : `${added} Prüfsumme(n) ergänzt.`);
