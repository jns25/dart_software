import BetterSqlite3 from 'better-sqlite3';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { x01ConfigSchema } from '@willy-pally/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import { dayStamp, KEEP_BACKUPS, listBackups } from '../src/db/backup';
import { openStorage } from '../src/db/database';
import type { Storage } from '../src/db/database';
import { checksumOf, loadMigrations, MigrationError } from '../src/db/migrations';
import { SqliteEventStore } from '../src/db/sqlite-event-store';

const cfg = (startScore: number) => x01ConfigSchema.parse({ startScore });

const REAL_MIGRATIONS = resolve(import.meta.dirname, '../migrations');

let root: string;
const opened: Storage[] = [];
const apps: App[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wp-db-'));
});

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close().catch(() => undefined);
  for (const storage of opened.splice(0)) if (storage.db.open) storage.db.close();
  rmSync(root, { recursive: true, force: true });
});

/** A migrations folder with the real first migration plus the given extra ones. */
function migrationsDir(name: string, extra: Record<string, string> = {}): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(REAL_MIGRATIONS, '0001_init.sql'), join(dir, '0001_init.sql'));
  const sums: Record<string, string> = {
    '0001_init.sql': checksumOf(readFileSync(join(dir, '0001_init.sql'), 'utf8')),
  };
  for (const [file, sql] of Object.entries(extra)) {
    writeFileSync(join(dir, file), sql);
    sums[file] = checksumOf(sql);
  }
  writeFileSync(join(dir, 'checksums.json'), JSON.stringify(sums));
  return dir;
}

function open(migrations: string, now = new Date(2026, 11, 4, 10), dir = join(root, 'data')) {
  const storage = openStorage({
    dir,
    name: 'willy',
    migrationsDir: migrations,
    appVersion: 't',
    now: () => now,
  });
  opened.push(storage);
  return storage;
}

function seedData(storage: Storage): void {
  const { db } = storage;
  db.prepare(
    "INSERT INTO players (id, name, call_name, color, created_at) VALUES ('p1', 'Jonas', 'Jonas', '#fff', 'x')",
  ).run();
  db.prepare(
    "INSERT INTO matches (id, config_json, status, started_at, app_version) VALUES ('m1', '{}', 'running', 'x', 't')",
  ).run();
  db.prepare(
    "INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES ('m1', 1, 'MatchCreated', '{}', 'x')",
  ).run();
}

describe('Migrationen laden', () => {
  it('die echten Migrationen stimmen mit checksums.json überein', () => {
    const migrations = loadMigrations(REAL_MIGRATIONS);
    expect(migrations.length).toBeGreaterThan(0);
    migrations.forEach((m, i) => expect(m.version).toBe(i + 1));
  });

  it('Zeilenenden ändern die Prüfsumme nicht', () => {
    expect(checksumOf('a\r\nb\r\n')).toBe(checksumOf('a\nb\n'));
  });

  it('lehnt eine nachträglich geänderte Migration ab', () => {
    const dir = migrationsDir('geaendert');
    writeFileSync(
      join(dir, '0001_init.sql'),
      `${readFileSync(join(dir, '0001_init.sql'), 'utf8')}\n-- heimlich`,
    );
    expect(() => loadMigrations(dir)).toThrow(/nachträglich geändert/);
  });

  it('lehnt fehlende Prüfsumme, Lücken, falsche Namen und verwaiste Einträge ab', () => {
    const noSum = migrationsDir('ohne-summe');
    writeFileSync(join(noSum, '0002_x.sql'), 'SELECT 1;');
    expect(() => loadMigrations(noSum)).toThrow(/Prüfsumme/);

    const gap = migrationsDir('luecke', { '0003_x.sql': 'SELECT 1;' });
    expect(() => loadMigrations(gap)).toThrow(/lückenlos/);

    const badName = migrationsDir('name', { 'zwei.sql': 'SELECT 1;' });
    expect(() => loadMigrations(badName)).toThrow(/Ungültiger Migrationsname/);

    const orphan = migrationsDir('verwaist');
    const sums = JSON.parse(readFileSync(join(orphan, 'checksums.json'), 'utf8')) as Record<
      string,
      string
    >;
    writeFileSync(
      join(orphan, 'checksums.json'),
      JSON.stringify({ ...sums, '0002_weg.sql': 'abc' }),
    );
    expect(() => loadMigrations(orphan)).toThrow(MigrationError);
  });
});

describe('Datenbank öffnen', () => {
  it('legt eine neue Datenbank auf dem neuesten Stand an', () => {
    const storage = open(REAL_MIGRATIONS);
    expect(storage.readOnly).toBe(false);
    expect(storage.report).toMatchObject({
      created: true,
      from: 0,
      migrationBackup: null,
      dailyBackup: null,
    });
    const tables = storage.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(
      expect.arrayContaining(['meta', 'players', 'matches', 'match_players', 'match_events']),
    );
  });

  it('läuft rein im Speicher, ohne Dateien', () => {
    const storage = openStorage({
      dir: ':memory:',
      name: 'willy',
      migrationsDir: REAL_MIGRATIONS,
      appVersion: 't',
    });
    opened.push(storage);
    expect(storage.report.to).toBeGreaterThan(0);
    expect(storage.report.dailyBackup).toBeNull();
  });

  it('merkt sich die App-Version des letzten Starts', () => {
    const storage = open(REAL_MIGRATIONS);
    const row = storage.db.prepare("SELECT value FROM meta WHERE key = 'last_app_version'").get();
    expect(row).toEqual({ value: 't' });
  });

  it('Ereignisse sind append-only und Spieler lassen sich nicht löschen', () => {
    const { db } = open(REAL_MIGRATIONS);
    seedData({ db } as Storage);
    expect(() => db.prepare("UPDATE match_events SET type = 'x'").run()).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM match_events').run()).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM players').run()).toThrow(/nie gelöscht/);
  });
});

describe('Backups', () => {
  it('sichert beim ersten Start des Tages, aber nur einmal pro Tag', () => {
    const migrations = REAL_MIGRATIONS;
    open(migrations).db.close();
    const second = open(migrations, new Date(2026, 11, 4, 18));
    expect(second.report.dailyBackup).toContain('taeglich-2026-12-04');
    second.db.close();
    expect(open(migrations, new Date(2026, 11, 4, 23)).report.dailyBackup).toBeNull();
    const nextDay = open(migrations, new Date(2026, 11, 5, 8));
    expect(nextDay.report.dailyBackup).toContain('taeglich-2026-12-05');
    expect(listBackups(join(root, 'data', 'backups'), 'willy')).toHaveLength(2);
  });

  it('behält nur die letzten 30 Tagessicherungen', () => {
    open(REAL_MIGRATIONS).db.close();
    for (let day = 0; day < KEEP_BACKUPS + 5; day++) {
      open(REAL_MIGRATIONS, new Date(2026, 0, 1 + day, 8)).db.close();
    }
    const files = listBackups(join(root, 'data', 'backups'), 'willy');
    expect(files).toHaveLength(KEEP_BACKUPS);
    // The newest are kept.
    expect(files[0]).toContain(dayStamp(new Date(2026, 0, 1 + KEEP_BACKUPS + 4)));
  });

  it('eine Sicherung ist eine vollständige, lesbare Datenbank', () => {
    const first = open(REAL_MIGRATIONS);
    seedData(first);
    first.db.close();
    const second = open(REAL_MIGRATIONS);
    const backup = second.report.dailyBackup as string;
    const copy = new BetterSqlite3(backup, { readonly: true });
    expect(copy.prepare('SELECT name FROM players').all()).toEqual([{ name: 'Jonas' }]);
    copy.close();
  });
});

describe('Migration eines bestehenden Stands (PLAN §6 Nr. 7)', () => {
  const v2 = {
    '0002_walkon.sql':
      "ALTER TABLE players ADD COLUMN note TEXT; INSERT INTO meta (key, value) VALUES ('x', '1');",
  };

  it('sichert vorher und lässt Spieler, Spiele und Ereignisse unverändert', () => {
    const v1Only = migrationsDir('v1');
    const first = open(v1Only);
    seedData(first);
    first.db.close();

    const migrated = open(migrationsDir('v2', v2));
    expect(migrated.report).toMatchObject({ from: 1, to: 2 });
    const backup = migrated.report.migrationBackup as string;
    expect(backup).toMatch(/vor-migration-v1/);

    // The safety copy is the old state.
    const old = new BetterSqlite3(backup, { readonly: true });
    expect(old.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()).toEqual({
      value: '1',
    });
    expect(old.prepare('SELECT name FROM players').all()).toEqual([{ name: 'Jonas' }]);
    old.close();

    // The migrated database kept everything and gained the new column.
    expect(migrated.db.prepare('SELECT name, note FROM players').all()).toEqual([
      { name: 'Jonas', note: null },
    ]);
    expect(migrated.db.prepare('SELECT COUNT(*) AS n FROM match_events').get()).toEqual({ n: 1 });
    expect(migrated.db.prepare('SELECT COUNT(*) AS n FROM matches').get()).toEqual({ n: 1 });
  });

  it('rollt eine fehlgeschlagene Migration vollständig zurück und lässt die Sicherung da', () => {
    const first = open(migrationsDir('v1'));
    seedData(first);
    first.db.close();

    const broken = migrationsDir('kaputt', {
      '0002_kaputt.sql': 'CREATE TABLE halb (id INTEGER); INSERT INTO gibt_es_nicht VALUES (1);',
    });
    expect(() => open(broken)).toThrow(/zurückgerollt/);

    const after = open(migrationsDir('v1'));
    expect(after.report.to).toBe(1);
    expect(
      after.db.prepare("SELECT name FROM sqlite_master WHERE name = 'halb'").get(),
    ).toBeUndefined();
    expect(after.db.prepare('SELECT name FROM players').all()).toEqual([{ name: 'Jonas' }]);
    expect(
      readdirSync(join(root, 'data', 'backups')).some((f) => f.includes('vor-migration')),
    ).toBe(true);
  });

  it('startet nicht, wenn eine schon angewendete Migration im Nachhinein geändert wurde', () => {
    const dir = migrationsDir('v1');
    open(dir).db.close();
    // Someone edits the applied migration and also "fixes" the recorded checksum.
    const file = join(dir, '0001_init.sql');
    const edited = `${readFileSync(file, 'utf8')}\n-- nachträglich`;
    writeFileSync(file, edited);
    writeFileSync(
      join(dir, 'checksums.json'),
      JSON.stringify({ '0001_init.sql': checksumOf(edited) }),
    );
    expect(() => open(dir)).toThrow(/unterscheidet sich/);
  });

  it('öffnet eine Datenbank aus einer neueren Version nur lesend', () => {
    const newer = open(migrationsDir('v2', v2));
    seedData(newer);
    newer.db.close();

    const old = open(migrationsDir('v1'));
    expect(old.readOnly).toBe(true);
    expect(old.notice).toMatch(/neueren Version/);
    expect(old.db.prepare('SELECT name FROM players').all()).toEqual([{ name: 'Jonas' }]);
    expect(() => old.db.prepare("UPDATE players SET name = 'x'").run()).toThrow(/readonly/i);
    // No backup, no migration, nothing written.
    expect(old.report.dailyBackup).toBeNull();
    expect(existsSync(join(root, 'data', 'backups'))).toBe(false);
  });
});

describe('SqliteEventStore', () => {
  function store() {
    const storage = open(REAL_MIGRATIONS);
    seedPlayers(storage);
    return {
      storage,
      store: new SqliteEventStore(storage.db, 't', () => new Date('2026-12-04T10:00:00Z')),
    };
  }

  function seedPlayers(storage: Storage): void {
    for (const id of ['a', 'b']) {
      storage.db
        .prepare(
          "INSERT INTO players (id, name, call_name, color, created_at) VALUES (?, ?, ?, '#fff', 'x')",
        )
        .run(id, id.toUpperCase(), id.toUpperCase());
    }
  }

  it('speichert Spiel, Sitzplätze und Ereignisse und liest sie wieder', () => {
    const { storage, store: s } = store();
    const config = cfg(301);
    s.append('m1', {
      type: 'MatchCreated',
      config,
      players: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    });
    const dart = s.append('m1', {
      type: 'DartThrown',
      segment: { sector: 20, ring: 'T' },
      source: 'simulator',
      coords: { x: 1, y: 2 },
    });
    s.append('m1', { type: 'BoardCleared' });

    expect(dart).toMatchObject({ seq: 2, createdAt: '2026-12-04T10:00:00.000Z' });
    const events = s.list('m1');
    expect(events.map((e) => [e.seq, e.type])).toEqual([
      [1, 'MatchCreated'],
      [2, 'DartThrown'],
      [3, 'BoardCleared'],
    ]);
    expect(events[1]).toMatchObject({ segment: { sector: 20, ring: 'T' }, coords: { x: 1, y: 2 } });
    expect(
      storage.db.prepare('SELECT seat, player_id FROM match_players ORDER BY seat').all(),
    ).toEqual([
      { seat: 0, player_id: 'a' },
      { seat: 1, player_id: 'b' },
    ]);
    expect(s.list('unbekannt')).toEqual([]);
  });

  it('merkt sich den Ausgang und findet das zuletzt laufende Spiel', () => {
    const { storage, store: s } = store();
    const config = cfg(301);
    const players = [{ id: 'a', name: 'A' }];
    s.append('alt', { type: 'MatchCreated', config, players });
    s.append('neu', { type: 'MatchCreated', config, players });
    expect(s.latestRunning()?.id).toBe('neu');
    s.setStatus('neu', 'finished', { a: 1 });
    expect(s.latestRunning()?.id).toBe('alt');
    expect(
      storage.db
        .prepare("SELECT status, ended_at IS NOT NULL AS ended FROM matches WHERE id = 'neu'")
        .get(),
    ).toEqual({ status: 'finished', ended: 1 });
    expect(
      storage.db.prepare("SELECT final_rank FROM match_players WHERE match_id = 'neu'").get(),
    ).toEqual({ final_rank: 1 });
    s.setStatus('neu', 'running');
    expect(storage.db.prepare("SELECT ended_at FROM matches WHERE id = 'neu'").get()).toEqual({
      ended_at: null,
    });
  });

  it('meldet ein unlesbares Ereignis, statt es zu überspringen', () => {
    const { storage, store: s } = store();
    storage.db
      .prepare(
        "INSERT INTO matches (id, config_json, status, started_at, app_version) VALUES ('m9', '{}', 'running', 'x', 't')",
      )
      .run();
    storage.db
      .prepare(
        "INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES ('m9', 1, 'Unbekannt', '{}', 'x')",
      )
      .run();
    expect(() => s.list('m9')).toThrow(/nicht lesbar/);
  });
});

describe('Server mit Datenbank', () => {
  const config = {
    host: '127.0.0.1',
    port: 0,
    source: 'simulator',
    devData: false,
    seedPlayers: true,
  } as const;

  async function start(storage: Storage): Promise<App> {
    const app = await buildApp({
      config,
      logger: false,
      simulatorSeed: 3,
      storage,
      appVersion: 't',
    });
    apps.push(app);
    await app.listen();
    return app;
  }

  it('bringt Spieler und ein laufendes Spiel nach einem Neustart zurück', async () => {
    const first = await start(open(REAL_MIGRATIONS));
    const players = first.service.snapshot().players;
    expect(players.map((p) => p.name)).toEqual(['Jonas', 'Lisa', 'Tom', 'Anna']);
    first.service.execute({
      type: 'createMatch',
      playerIds: players.slice(0, 2).map((p) => p.id),
      config: cfg(501),
    });
    for (const sector of [20, 20, 19]) {
      first.service.execute({ type: 'simThrow', segment: { sector, ring: 'T' } });
    }
    const before = first.service.snapshot().match;
    expect(before?.state.legPlayers[players[0]!.id]?.remaining).toBe(501 - 60 - 60 - 57);
    await first.close();

    // A fresh process: same file, nothing in memory.
    const second = await start(open(REAL_MIGRATIONS, new Date(2026, 11, 4, 12)));
    const after = second.service.snapshot();
    expect(after.players.map((p) => p.name)).toEqual(['Jonas', 'Lisa', 'Tom', 'Anna']); // no duplicates
    expect(after.match?.id).toBe(before?.id);
    expect(after.match?.eventCount).toBe(before?.eventCount);
    expect(after.match?.state.legPlayers).toEqual(before?.state.legPlayers);
    expect(after.match?.state.phase).toBe('awaiting-takeout');

    // And it keeps going: the board is emptied and the next player is up.
    second.service.execute({ type: 'simTakeout' });
    expect(second.service.snapshot().match?.state.activePlayerId).toBe(players[1]!.id);
  });

  it('nimmt ein beendetes Spiel nicht wieder auf, merkt sich aber Ausgang und Platzierung', async () => {
    const first = await start(open(REAL_MIGRATIONS));
    const [jonas] = first.service.snapshot().players;
    first.service.execute({
      type: 'createMatch',
      playerIds: [jonas!.id],
      config: cfg(40),
    });
    first.service.execute({ type: 'simThrow', segment: { sector: 20, ring: 'D' } });
    expect(first.service.snapshot().match?.state.phase).toBe('finished');
    await first.close();

    const storage = open(REAL_MIGRATIONS, new Date(2026, 11, 4, 12));
    expect(storage.db.prepare('SELECT status FROM matches').all()).toEqual([
      { status: 'finished' },
    ]);
    expect(storage.db.prepare('SELECT final_rank FROM match_players').all()).toEqual([
      { final_rank: 1 },
    ]);
    const second = await start(storage);
    expect(second.service.snapshot().match).toBeNull();
  });

  it('hält ein abgebrochenes Spiel als abgebrochen fest', async () => {
    const storage = open(REAL_MIGRATIONS);
    const app = await start(storage);
    const [jonas] = app.service.snapshot().players;
    app.service.execute({
      type: 'createMatch',
      playerIds: [jonas!.id],
      config: cfg(501),
    });
    app.service.execute({ type: 'abortMatch' });
    expect(storage.db.prepare('SELECT status FROM matches').all()).toEqual([{ status: 'aborted' }]);
  });

  it('verweigert in einer zu neuen Datenbank jede Änderung und sagt warum', async () => {
    const newer = open(migrationsDir('v2', { '0002_x.sql': 'CREATE TABLE neu (id INTEGER);' }));
    newer.db.close();
    const app = await start(open(migrationsDir('v1')));
    const snapshot = app.service.snapshot();
    expect(snapshot.storageNotice).toMatch(/neueren Version/);
    expect(snapshot.players).toEqual([]); // no demo players written
    expect(() => app.service.execute({ type: 'abortMatch' })).toThrow(/neueren Version/);
    const response = await app.fastify.inject({
      method: 'POST',
      url: '/api/players',
      payload: { name: 'X' },
    });
    expect(response.statusCode).toBe(409);
    expect((await app.fastify.inject({ method: 'GET', url: '/api/players' })).statusCode).toBe(200);
  });

  it('ein unlesbares gespeichertes Spiel stoppt den Start nicht', async () => {
    const storage = open(REAL_MIGRATIONS);
    storage.db
      .prepare(
        "INSERT INTO matches (id, config_json, status, started_at, app_version) VALUES ('kaputt', '{}', 'running', 'x', 't')",
      )
      .run();
    storage.db
      .prepare(
        "INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES ('kaputt', 1, 'Unbekannt', '{}', 'x')",
      )
      .run();
    const app = await start(storage);
    expect(app.service.snapshot().match).toBeNull();
  });
});
