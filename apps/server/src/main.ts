import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp } from './app';
import { defaultDataDir, loadConfig } from './config';
import { openStorage } from './db/database';
import { RESTART_EXIT_CODE, Updater } from './updater';

const config = loadConfig();
const dataDir = defaultDataDir();
// The packaged program (see scripts/package.mjs) keeps its version in app/package.json beside the
// bundle; in the source tree it is the server's own package.json one folder up.
function readVersion(): string {
  if (process.env.WP_VERSION) return process.env.WP_VERSION;
  for (const file of ['package.json', '../package.json']) {
    const path = resolve(import.meta.dirname, file);
    if (existsSync(path)) {
      const version = (JSON.parse(readFileSync(path, 'utf8')) as { version?: string }).version;
      if (version) return version;
    }
  }
  return 'dev';
}
const appVersion = readVersion();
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
// Only the packaged program (the start script sets WP_HOME) can replace itself.
const installDir = process.env.WP_HOME || undefined;
const updater =
  process.env.WP_UPDATE === '0'
    ? undefined
    : new Updater({
        current: appVersion,
        repo: 'jns25/dart_software',
        installDir,
        requestRestart: () => setTimeout(() => void restart(), 1500),
      });
const app = await buildApp({
  config,
  webDir,
  soundsDir: join(dataDir, 'sounds'),
  storage,
  appVersion,
  dataDir,
  updater,
});
const log = app.fastify.log;
log.info(`Datenbank: ${join(dataDir, `${dbName}.db`)} (Stand ${storage.report.to})`);
if (storage.report.migrationBackup)
  log.info(`Sicherung vor Migration: ${storage.report.migrationBackup}`);
if (storage.report.dailyBackup) log.info(`Tägliche Sicherung: ${storage.report.dailyBackup}`);
if (storage.notice) log.warn(storage.notice);

const port = await app.listen();
log.info(`Willy Pally läuft auf http://${config.host}:${port} (Wurfquelle: ${app.sources.active})`);

if (process.env.WP_JUST_UPDATED === '1' && installDir) {
  // Tells the start script that the new version came up, so it does not roll back.
  mkdirSync(join(installDir, 'update'), { recursive: true });
  writeFileSync(join(installDir, 'update', 'healthy'), appVersion);
}

// Looks for a newer release right away, then every few hours while the program stays open.
if (updater && app.settings.all().updateCheck !== false) {
  void updater.check(true);
  setInterval(
    () => {
      if (app.settings.all().updateCheck !== false) void updater.check(true);
    },
    6 * 60 * 60 * 1000,
  ).unref();
}

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  log.info(`${signal} empfangen, fahre herunter`);
  await app.close();
  process.exit(0);
}
/** Stops with the code that makes the start script swap in the staged update. */
async function restart(): Promise<void> {
  if (closing) return;
  closing = true;
  log.info('Update bereit, starte neu');
  await app.close();
  process.exit(RESTART_EXIT_CODE);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
