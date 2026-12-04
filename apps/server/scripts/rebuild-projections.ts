/**
 * Rebuilds the `darts` table from the event log (PLAN.md §5). Safe to run any time:
 * the table only mirrors `match_events`. Stop the server first.
 *
 *   pnpm --filter @willy-pally/server db:rebuild-projections
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defaultDataDir, loadConfig } from '../src/config';
import { openStorage } from '../src/db/database';
import { rebuildProjections } from '../src/db/projection';

const config = loadConfig();
const appVersion = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')) as {
    version: string;
  }
).version;
const storage = openStorage({
  dir: defaultDataDir(),
  name: config.source === 'simulator' ? 'willy-simulator' : 'willy',
  migrationsDir: resolve(import.meta.dirname, '../migrations'),
  appVersion,
});
if (storage.readOnly) {
  console.error(storage.notice);
  process.exit(1);
}
const report = rebuildProjections(storage.db);
storage.db.close();
console.log(`${report.matches} Spiele, ${report.darts} Darts neu aufgebaut.`);
for (const failure of report.failed)
  console.error(`Übersprungen: ${failure.matchId}: ${failure.error}`);
process.exit(report.failed.length > 0 ? 1 : 0);
