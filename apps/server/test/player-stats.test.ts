import { x01ConfigSchema } from '@willy-pally/engine';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import { IN_MEMORY, openStorage } from '../src/db/database';
import type { Storage } from '../src/db/database';
import { computeStats, rangeStart } from '../src/db/player-stats';
import type { StatsDart } from '../src/db/player-stats';

const base = { playerId: 'p', range: 'all', includeSimulator: true } as const;
let seq = 0;

/** One counted dart; the defaults describe a plain single 20 in round 1 of leg 1. */
function dart(over: Partial<StatsDart>): StatsDart {
  seq += 1;
  return {
    matchId: 'm1',
    matchStartedAt: '2026-12-01T10:00:00.000Z',
    setNo: 1,
    legNo: 1,
    turnNo: 0,
    roundNo: 1,
    dartNo: seq,
    sector: 20,
    ring: 'S',
    scored: 20,
    remainingBefore: 501,
    bust: false,
    checkout: false,
    ...over,
  };
}

/** A turn of three darts with the given scores. */
function turn(turnNo: number, scores: number[], over: Partial<StatsDart> = {}): StatsDart[] {
  return scores.map((scored, i) =>
    dart({ turnNo, roundNo: turnNo + 1, dartNo: i + 1, scored, ...over }),
  );
}

describe('computeStats', () => {
  it('ist ohne Darts leer, nicht kaputt', () => {
    expect(computeStats(base, [], [])).toMatchObject({
      darts: 0,
      average: null,
      firstNine: null,
      doubleRate: null,
      matches: 0,
      trend: [],
    });
  });

  it('rechnet Average, First 9 und die Hohen Aufnahmen', () => {
    const darts = [
      ...turn(0, [60, 60, 60]), // 180
      ...turn(1, [20, 20, 20]), // 60
      ...turn(2, [60, 20, 20]), // 100
      ...turn(3, [1, 1, 1]), // not part of the first nine
    ];
    const stats = computeStats(base, darts, []);
    expect(stats.darts).toBe(12);
    expect(stats.average).toBeCloseTo(((180 + 60 + 100 + 3) / 12) * 3);
    expect(stats.firstNine).toBeCloseTo(((180 + 60 + 100) / 9) * 3);
    expect(stats.highestTurn).toBe(180);
    expect(stats.count180).toBe(1);
    expect(stats.count140).toBe(1);
    expect(stats.count100).toBe(2);
  });

  it('wertet eine Bust-Aufnahme mit null', () => {
    const darts = [
      ...turn(0, [60, 60, 0], { bust: false }),
      ...turn(1, [60, 60, 0]).map((d, i) => (i === 2 ? { ...d, bust: true } : d)),
    ];
    const stats = computeStats(base, darts, []);
    expect(stats.average).toBeCloseTo((120 / 6) * 3);
    expect(stats.highestTurn).toBe(120);
  });

  it('zählt Doppelversuche und Treffer, Legs und das höchste Finish', () => {
    const darts = [
      dart({ turnNo: 0, dartNo: 1, remainingBefore: 170, scored: 60 }),
      dart({ turnNo: 0, dartNo: 2, remainingBefore: 110, scored: 60 }),
      dart({ turnNo: 0, dartNo: 3, remainingBefore: 50, scored: 0, ring: 'S', sector: 18 }), // Doppel-Versuch
      dart({ turnNo: 1, dartNo: 1, remainingBefore: 32, scored: 0, ring: 'S', sector: 8 }), // Versuch daneben
      dart({
        turnNo: 1,
        dartNo: 2,
        remainingBefore: 32,
        scored: 32,
        ring: 'D',
        sector: 16,
        checkout: true,
      }),
    ];
    const stats = computeStats(base, darts, []);
    expect(stats.doubleAttempts).toBe(3);
    expect(stats.doubleHits).toBe(1);
    expect(stats.doubleRate).toBeCloseTo(1 / 3);
    expect(stats.legsWon).toBe(1);
    expect(stats.highestFinish).toBe(32);
  });

  it('zählt Treffer pro Feld und Fehlwürfe getrennt', () => {
    const darts = [
      dart({ sector: 20, ring: 'T' }),
      dart({ sector: 20, ring: 'T' }),
      dart({ sector: 25, ring: 'DB' }),
      dart({ sector: 0, ring: 'MISS', scored: 0 }),
    ];
    const stats = computeStats(base, darts, []);
    expect(stats.heat).toEqual({ '20:T': 2, '25:DB': 1 });
    expect(stats.misses).toBe(1);
  });

  it('zählt Siege nur für beendete Spiele mit Platz 1 und baut den Verlauf', () => {
    const early = { matchId: 'a', matchStartedAt: '2026-12-01T10:00:00.000Z' };
    const late = { matchId: 'b', matchStartedAt: '2026-12-02T10:00:00.000Z' };
    const darts = [...turn(0, [60, 60, 60], late), ...turn(0, [20, 20, 20], early)];
    const stats = computeStats(base, darts, [
      { matchId: 'a', finalRank: 1, finished: true },
      { matchId: 'b', finalRank: 1, finished: false },
    ]);
    expect(stats.matches).toBe(2);
    expect(stats.wins).toBe(1);
    expect(stats.trend.map((t) => t.matchId)).toEqual(['a', 'b']);
    expect(stats.trend.map((t) => Math.round(t.average))).toEqual([60, 180]);
  });
});

describe('rangeStart', () => {
  const now = new Date(2026, 11, 4, 15, 30);
  it('kennt alle vier Zeiträume', () => {
    expect(rangeStart('all', now)).toBeNull();
    expect(rangeStart('today', now)).toBe(new Date(2026, 11, 4).toISOString());
    expect(rangeStart('7d', now)).toBe(new Date(now.getTime() - 7 * 86_400_000).toISOString());
    expect(rangeStart('30d', now)).toBe(new Date(now.getTime() - 30 * 86_400_000).toISOString());
  });
});

describe('Spielerstatistik per API', () => {
  const apps: App[] = [];
  const storages: Storage[] = [];
  afterEach(async () => {
    for (const app of apps.splice(0)) await app.close().catch(() => undefined);
    for (const s of storages.splice(0)) if (s.db.open) s.db.close();
  });

  async function start(): Promise<App> {
    const storage = openStorage({
      dir: IN_MEMORY,
      name: 'willy',
      migrationsDir: resolve(import.meta.dirname, '../migrations'),
      appVersion: 't',
    });
    storages.push(storage);
    const app = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: true,
      },
      logger: false,
      simulatorSeed: 3,
      storage,
      appVersion: 't',
    });
    apps.push(app);
    await app.listen();
    return app;
  }

  it('wertet ein echtes Spiel aus der Datenbank aus', async () => {
    const app = await start();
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

    const get = async (id: string, query = '?simulator=1') =>
      (await app.fastify.inject(`/api/players/${id}/stats${query}`)).json();

    expect(await get(b!.id)).toMatchObject({
      darts: 1,
      average: 120,
      matches: 1,
      wins: 1,
      legsWon: 1,
      highestFinish: 40,
      doubleAttempts: 1,
      doubleHits: 1,
    });
    expect(await get(a!.id)).toMatchObject({
      darts: 3,
      average: 6,
      wins: 0,
      misses: 1,
      heat: { '1:S': 1, '5:S': 1 },
    });
    // Simulator darts stay out unless asked for.
    expect(await get(b!.id, '')).toMatchObject({ darts: 0, average: null });
    expect(await get(b!.id, '?simulator=1&range=today')).toMatchObject({ darts: 1 });
  });

  it('lehnt einen unbekannten Zeitraum ab und kennt unbekannte Spieler', async () => {
    const app = await start();
    const bad = await app.fastify.inject('/api/players/x/stats?range=immer');
    expect(bad.statusCode).toBe(400);
    const unknown = await app.fastify.inject('/api/players/gibts-nicht/stats');
    expect(unknown.json()).toMatchObject({ darts: 0, matches: 0, average: null });
  });
});
