import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp } from './app';
import { defaultDataDir, loadConfig } from './config';
import { openStorage } from './db/database';

const config = loadConfig();
const dataDir = defaultDataDir();
// The packaged program (see scripts/package.mjs) has no package.json and no source tree around it.
const appVersion =
  process.env.WP_VERSION ??
  (
    JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')) as {
      version: string;
    }
  ).version;
const migrationsDir =
  process.env.WP_MIGRATIONS_DIR ?? resolve(import.meta.dirname, '../migrations');
const dbName = config.devData ? 'willy-simulator' : 'willy';

// Development data (WP_SOURCE=simulator) lives in its own file so it never mixes with real matches.
const storage = openStorage({
  dir: dataDir,
  name: dbName,
  migrationsDir,
  appVersion,
});

// `pnpm build` puts the web app in apps/web/dist; the server delivers it so one port is enough.
const webDir = process.env.WP_WEB_DIR ?? resolve(import.meta.dirname, '../../web/dist');
const app = await buildApp({
  config,
  webDir,
  soundsDir: join(dataDir, 'sounds'),
  storage,
  appVersion,
  dataDir,
});
const log = app.fastify.log;
log.info(`Datenbank: ${join(dataDir, `${dbName}.db`)} (Stand ${storage.report.to})`);
if (storage.report.migrationBackup)
  log.info(`Sicherung vor Migration: ${storage.report.migrationBackup}`);
if (storage.report.dailyBackup) log.info(`Tägliche Sicherung: ${storage.report.dailyBackup}`);
if (storage.notice) log.warn(storage.notice);

const port = await app.listen();
log.info(`Willy Pally läuft auf http://${config.host}:${port} (Wurfquelle: ${app.sources.active})`);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info(`${signal} empfangen, fahre herunter`);
  await app.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
