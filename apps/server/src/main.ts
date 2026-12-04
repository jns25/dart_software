import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp } from './app';
import { defaultDataDir, loadConfig } from './config';
import { loadCredentials } from './autodarts-credentials';
import { openStorage } from './db/database';

const config = loadConfig();
const dataDir = defaultDataDir();
const appVersion = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8')) as {
    version: string;
  }
).version;

// Development data (simulator) lives in its own file so it never mixes with real matches.
const storage = openStorage({
  dir: dataDir,
  name: config.source === 'simulator' ? 'willy-simulator' : 'willy',
  migrationsDir: resolve(import.meta.dirname, '../migrations'),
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
  credentials: config.source === 'autodarts' ? loadCredentials(dataDir) : undefined,
});
const log = app.fastify.log;
log.info(
  `Datenbank: ${join(dataDir, config.source === 'simulator' ? 'willy-simulator.db' : 'willy.db')} (Stand ${storage.report.to})`,
);
if (storage.report.migrationBackup)
  log.info(`Sicherung vor Migration: ${storage.report.migrationBackup}`);
if (storage.report.dailyBackup) log.info(`Tägliche Sicherung: ${storage.report.dailyBackup}`);
if (storage.notice) log.warn(storage.notice);

const port = await app.listen();
log.info(`Willy Pally läuft auf http://${config.host}:${port} (Quelle: ${config.source})`);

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
