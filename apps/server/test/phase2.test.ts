import { x01ConfigSchema } from '@willy-pally/engine';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import { IN_MEMORY, openStorage } from '../src/db/database';
import type { Storage } from '../src/db/database';
import { checksumOf } from '../src/db/migrations';
import { rebuildProjections } from '../src/db/projection';
import { SourceLog, SOURCE_LOG_DAYS } from '../src/db/source-log';

const REAL = resolve(import.meta.dirname, '../migrations');
const config = {
  host: '127.0.0.1',
  port: 0,
  source: 'simulator',
  devData: false,
  seedPlayers: true,
} as const;

let root: string;
const apps: App[] = [];
const storages: Storage[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wp-p2-'));
});
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  for (const s of storages.splice(0)) if (s.db.open) s.db.close();
  rmSync(root, { recursive: true, force: true });
});

function storage(dir: string, now = new Date(2026, 11, 4, 10)): Storage {
  const s = openStorage({
    dir,
    name: 'willy',
    migrationsDir: REAL,
    appVersion: 't',
    now: () => now,
  });
  storages.push(s);
  return s;
}

async function start(s: Storage, seedPlayers = true): Promise<App> {
  const app = await buildApp({
    config: { ...config, seedPlayers },
    logger: false,
    simulatorSeed: 3,
    storage: s,
    appVersion: 't',
  });
  apps.push(app);
  await app.listen();
  return app;
}

/** Plays a 2-player 40-point match to the end with a few extra darts, so there is data to project. */
function playMatch(app: App): string {
  const [a, b] = app.service.snapshot().players;
  app.service.execute({
    type: 'createMatch',
    playerIds: [a!.id, b!.id],
    config: x01ConfigSchema.parse({ startScore: 40 }),
  });
  app.service.execute({ type: 'simThrow', segment: { sector: 1, ring: 'S' } });
  app.service.execute({ type: 'simThrow', segment: { sector: 5, ring: 'S' } });
  app.service.execute({ type: 'simThrow', segment: { sector: 0, ring: 'MISS' } });
  app.service.execute({ type: 'simTakeout' });
  app.service.execute({ type: 'simThrow', segment: { sector: 20, ring: 'D' } });
  expect(app.service.snapshot().match?.state.phase).toBe('finished');
  return app.service.snapshot().match!.id;
}

describe('Migration 0002 auf bestehendem Stand', () => {
  it('behält Spieler und Spiele aus Stand 1 und legt die neuen Tabellen an', () => {
    const v1 = join(root, 'v1');
    mkdirSync(v1);
    copyFileSync(join(REAL, '0001_init.sql'), join(v1, '0001_init.sql'));
    const sql = readFileSync(join(v1, '0001_init.sql'), 'utf8');
    writeFileSync(join(v1, 'checksums.json'), JSON.stringify({ '0001_init.sql': checksumOf(sql) }));
    const dir = join(root, 'data');
    const old = openStorage({ dir, name: 'willy', migrationsDir: v1, appVersion: 't' });
    old.db
      .prepare(
        "INSERT INTO players (id, name, call_name, color, created_at) VALUES ('p', 'Jonas', 'Jonas', '#fff', 'x')",
      )
      .run();
    old.db.close();

    const now = openStorage({ dir, name: 'willy', migrationsDir: REAL, appVersion: 't' });
    storages.push(now);
    expect(now.report).toMatchObject({ from: 1, to: 2 });
    expect(now.report.migrationBackup).not.toBeNull();
    expect(now.db.prepare('SELECT name FROM players').all()).toEqual([{ name: 'Jonas' }]);
    for (const table of ['settings', 'game_templates', 'darts', 'source_log']) {
      expect(now.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});

describe('Einstellungen', () => {
  it('speichert pro Schlüssel, prüft bekannte Schlüssel, behält unbekannte', async () => {
    const app = await start(storage(IN_MEMORY));
    const put = (payload: unknown) =>
      app.fastify.inject({ method: 'PUT', url: '/api/settings', payload: payload as object });

    expect((await put({ theme: 'light', soundMuted: true, zukunft: { a: 1 } })).statusCode).toBe(
      200,
    );
    expect((await put({ effectsVolume: 5 })).statusCode).toBe(400);
    expect((await put({ theme: 'bunt' })).statusCode).toBe(400);
    expect((await put({ 'ungültig!': 1 })).statusCode).toBe(400);
    expect((await put([1, 2])).statusCode).toBe(400);
    // A rejected request changes nothing, not even its valid keys.
    expect((await put({ scale: 1.2, effectsVolume: 5 })).statusCode).toBe(400);

    const all = (await app.fastify.inject({ method: 'GET', url: '/api/settings' })).json();
    expect(all).toEqual({ theme: 'light', soundMuted: true, zukunft: { a: 1 } });

    await put({ theme: 'dark' });
    expect(
      (await app.fastify.inject({ method: 'GET', url: '/api/settings' })).json(),
    ).toMatchObject({
      theme: 'dark',
      soundMuted: true,
    });
    const cleared = await app.fastify.inject({ method: 'DELETE', url: '/api/settings' });
    expect(cleared.json()).toEqual({});
  });

  it('übersteht einen Neustart', async () => {
    const dir = join(root, 'data');
    const first = await start(storage(dir));
    await first.fastify.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { soundPack: 'Pub' },
    });
    await first.close();
    const second = await start(storage(dir, new Date(2026, 11, 5)));
    expect((await second.fastify.inject({ method: 'GET', url: '/api/settings' })).json()).toEqual({
      soundPack: 'Pub',
    });
  });
});

describe('Spielvorlagen', () => {
  it('legt an, ersetzt gleichnamige, löscht', async () => {
    const app = await start(storage(IN_MEMORY));
    const post = (name: string, startScore: number) =>
      app.fastify.inject({
        method: 'POST',
        url: '/api/templates',
        payload: { name, config: { startScore } },
      });
    const first = (await post('Feierabend', 301)).json();
    expect((await post('Feierabend', 701)).json()).toMatchObject({ id: first.id });
    expect((await post(' ', 301)).statusCode).toBe(400);
    const list = (await app.fastify.inject({ method: 'GET', url: '/api/templates' })).json();
    expect(list).toHaveLength(1);
    expect(list[0].config.startScore).toBe(701);
    expect(
      (await app.fastify.inject({ method: 'DELETE', url: `/api/templates/${first.id}` }))
        .statusCode,
    ).toBe(204);
    expect(
      (await app.fastify.inject({ method: 'DELETE', url: `/api/templates/${first.id}` }))
        .statusCode,
    ).toBe(404);
  });
});

describe('Dart-Projektion', () => {
  it('hält die Tabelle nach jedem Wurf aktuell, auch nach Korrektur und Undo', async () => {
    const s = storage(IN_MEMORY);
    const app = await start(s);
    const id = playMatch(app);
    const rows = s.db
      .prepare('SELECT * FROM darts WHERE match_id = ? ORDER BY dart_id')
      .all(id) as Record<string, number | string>[];
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => `${r.ring}${r.sector}`)).toEqual(['S1', 'S5', 'MISS0', 'D20']);
    expect(rows[3]).toMatchObject({
      checkout: 1,
      remaining_before: 40,
      remaining_after: 0,
      counted: 1,
    });

    const first = rows[0]!;
    app.service.execute({ type: 'undo' });
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM darts WHERE match_id = ?').get(id)).toEqual({
      n: 3,
    });
    app.service.execute({
      type: 'correctDart',
      dartId: first.dart_id as number,
      segment: { sector: 20, ring: 'T' },
    });
    expect(
      s.db.prepare('SELECT points, was_corrected FROM darts WHERE dart_id = ?').get(first.dart_id),
    ).toEqual({ points: 60, was_corrected: 1 });
  });

  it('lässt sich aus dem Ereignislog neu aufbauen', async () => {
    const s = storage(IN_MEMORY);
    const app = await start(s);
    const id = playMatch(app);
    const before = s.db.prepare('SELECT * FROM darts ORDER BY dart_id').all();
    s.db.prepare('DELETE FROM darts').run();
    const report = rebuildProjections(s.db);
    expect(report).toMatchObject({ matches: 1, darts: 4, failed: [] });
    expect(s.db.prepare('SELECT * FROM darts ORDER BY dart_id').all()).toEqual(before);
    expect(id).toBeTruthy();
  });

  it('meldet ein unlesbares Spiel, statt abzubrechen', () => {
    const s = storage(IN_MEMORY);
    s.db
      .prepare(
        "INSERT INTO matches (id, config_json, status, started_at, app_version) VALUES ('x', '{}', 'running', 'a', 't')",
      )
      .run();
    s.db
      .prepare(
        "INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES ('x', 1, 'Quatsch', '{}', 'a')",
      )
      .run();
    expect(rebuildProjections(s.db).failed).toHaveLength(1);
  });
});

describe('Rohlog der Wurfquelle', () => {
  it('speichert Nachrichten und räumt nach 14 Tagen auf', () => {
    const s = storage(IN_MEMORY);
    let now = new Date('2026-12-01T10:00:00Z');
    const log = new SourceLog(s.db, () => now);
    log.record('darts-caller', { event: 'throw' });
    now = new Date(now.getTime() + (SOURCE_LOG_DAYS - 1) * 86_400_000);
    log.record('darts-caller', 'text');
    expect(log.prune()).toBe(0);
    now = new Date(now.getTime() + 2 * 86_400_000);
    expect(log.prune()).toBe(1);
    expect(log.recent().map((e) => e.message)).toEqual(['text']);
  });
});

describe('Export und Import', () => {
  it('überträgt Spieler, Einstellungen, Vorlagen und Spiele und überschreibt nichts', async () => {
    const a = await start(storage(join(root, 'a')));
    const id = playMatch(a);
    await a.fastify.inject({ method: 'PUT', url: '/api/settings', payload: { theme: 'light' } });
    await a.fastify.inject({
      method: 'POST',
      url: '/api/templates',
      payload: { name: 'V', config: {} },
    });
    const exported = await a.fastify.inject({ method: 'GET', url: '/api/export' });
    expect(exported.headers['content-disposition']).toMatch(/willy-pally-export-.*\.json/);
    const data = exported.json();
    expect(data).toMatchObject({ format: 'willy-pally-export', version: 1 });
    expect(data.matches[0].events.length).toBeGreaterThan(5);

    const bStorage = storage(join(root, 'b'), new Date(2026, 11, 5));
    const b = await start(bStorage, false);
    await b.fastify.inject({ method: 'PUT', url: '/api/settings', payload: { theme: 'dark' } });
    const first = (
      await b.fastify.inject({ method: 'POST', url: '/api/import', payload: data })
    ).json();
    expect(first).toMatchObject({
      playersAdded: 4,
      matchesAdded: 1,
      templatesAdded: 1,
      settingsAdded: 0,
      settingsSkipped: 1, // the existing value stays
    });
    expect(first.backup).toMatch(/vor-import/);
    expect((await b.fastify.inject({ method: 'GET', url: '/api/settings' })).json()).toEqual({
      theme: 'dark',
    });
    expect(
      bStorage.db.prepare('SELECT COUNT(*) AS n FROM darts WHERE match_id = ?').get(id),
    ).toEqual({ n: 4 });
    expect(bStorage.db.prepare('SELECT status FROM matches').get()).toEqual({ status: 'finished' });
    expect(b.service.snapshot().players).toHaveLength(4);

    const second = (
      await b.fastify.inject({ method: 'POST', url: '/api/import', payload: data })
    ).json();
    expect(second).toMatchObject({
      playersAdded: 0,
      playersSkipped: 4,
      matchesAdded: 0,
      matchesSkipped: 1,
      templatesSkipped: 1,
    });
  });

  it('übernimmt ein laufendes Spiel nur als abgebrochen', async () => {
    const a = await start(storage(IN_MEMORY));
    const [p] = a.service.snapshot().players;
    a.service.execute({
      type: 'createMatch',
      playerIds: [p!.id],
      config: x01ConfigSchema.parse({}),
    });
    const data = (await a.fastify.inject({ method: 'GET', url: '/api/export' })).json();
    expect(data.matches[0].status).toBe('running');

    const bStorage = storage(IN_MEMORY);
    const b = await start(bStorage, false);
    await b.fastify.inject({ method: 'POST', url: '/api/import', payload: data });
    expect(bStorage.db.prepare('SELECT status FROM matches').get()).toEqual({ status: 'aborted' });
    expect(b.service.snapshot().match).toBeNull();
  });

  it('weist kaputte oder zu neue Dateien ab und ändert dann nichts', async () => {
    const a = await start(storage(IN_MEMORY));
    playMatch(a);
    const data = (await a.fastify.inject({ method: 'GET', url: '/api/export' })).json();

    const bStorage = storage(IN_MEMORY);
    const b = await start(bStorage, false);
    const post = (payload: unknown) =>
      b.fastify.inject({ method: 'POST', url: '/api/import', payload: payload as object });
    expect((await post({ hallo: 1 })).statusCode).toBe(400);
    expect((await post({ ...data, version: 99 })).json().error).toMatch(/neueren Version/);
    const broken = structuredClone(data);
    broken.matches[0].events[2].type = 'Quatsch';
    expect((await post(broken)).json().error).toMatch(/ungültig/);
    expect((await post({ ...data, settings: { scale: 99 } })).statusCode).toBe(400);
    expect(bStorage.db.prepare('SELECT COUNT(*) AS n FROM players').get()).toEqual({ n: 0 });
    expect(bStorage.db.prepare('SELECT COUNT(*) AS n FROM matches').get()).toEqual({ n: 0 });
  });
});

describe('Sicherungen per Schnittstelle', () => {
  it('listet, legt manuell an und liefert nur bekannte Dateien aus', async () => {
    const app = await start(storage(join(root, 'data')));
    expect((await app.fastify.inject({ method: 'GET', url: '/api/backups' })).json()).toEqual([]);
    const created = await app.fastify.inject({ method: 'POST', url: '/api/backups' });
    expect(created.statusCode).toBe(201);
    const [backup] = created.json();
    expect(backup).toMatchObject({ kind: 'manual' });
    expect(backup.size).toBeGreaterThan(0);

    const download = await app.fastify.inject({
      method: 'GET',
      url: `/api/backups/${backup.name}`,
    });
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload.subarray(0, 15).toString()).toBe('SQLite format 3');
    for (const name of ['..%2F..%2Fwilly.db', 'willy.db', 'gibtsnicht.db']) {
      expect(
        (await app.fastify.inject({ method: 'GET', url: `/api/backups/${name}` })).statusCode,
      ).toBe(404);
    }
  });

  it('ohne Datenbank ist die Liste leer und Anlegen nicht möglich', async () => {
    const app = await buildApp({ config, logger: false });
    apps.push(app);
    expect((await app.fastify.inject({ method: 'GET', url: '/api/backups' })).json()).toEqual([]);
    expect((await app.fastify.inject({ method: 'POST', url: '/api/backups' })).statusCode).toBe(
      501,
    );
    expect((await app.fastify.inject({ method: 'GET', url: '/api/export' })).statusCode).toBe(501);
    // Settings and templates still work from memory.
    expect(
      (
        await app.fastify.inject({
          method: 'PUT',
          url: '/api/settings',
          payload: { theme: 'light' },
        })
      ).statusCode,
    ).toBe(200);
  });
});
