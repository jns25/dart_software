import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import type { ServerMessage, Snapshot } from '../src/protocol';

interface Client {
  ws: WebSocket;
  messages: ServerMessage[];
  send(payload: unknown): void;
  waitFor<T extends ServerMessage>(predicate: (m: ServerMessage) => m is T): Promise<T>;
  waitFor(predicate: (m: ServerMessage) => boolean): Promise<ServerMessage>;
  lastState(): Snapshot;
}

async function connect(port: number, path = '/ws'): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  const messages: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()) as ServerMessage);
    for (const w of [...waiters]) w();
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return {
    ws,
    messages,
    send: (payload) => ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload)),
    waitFor: ((predicate: (m: ServerMessage) => boolean) =>
      new Promise<ServerMessage>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timeout beim Warten auf Nachricht')),
          3000,
        );
        const check = () => {
          const found = messages.find(predicate);
          if (found) {
            clearTimeout(timer);
            waiters.splice(waiters.indexOf(check), 1);
            resolve(found);
          }
        };
        waiters.push(check);
        check();
      })) as Client['waitFor'],
    lastState: () => {
      const states = messages.filter(
        (m): m is Extract<ServerMessage, { type: 'state' }> => m.type === 'state',
      );
      return states[states.length - 1]!.snapshot;
    },
  };
}

const isAck =
  (id: string) =>
  (m: ServerMessage): m is Extract<ServerMessage, { type: 'ack' }> =>
    m.type === 'ack' && m.id === id;
const isError =
  (id: string) =>
  (m: ServerMessage): m is Extract<ServerMessage, { type: 'error' }> =>
    m.type === 'error' && m.id === id;

let app: App;
let port: number;
const clients: Client[] = [];

async function newClient(): Promise<Client> {
  const client = await connect(port);
  clients.push(client);
  return client;
}

beforeEach(async () => {
  app = await buildApp({
    config: { host: '127.0.0.1', port: 0, source: 'simulator', devData: false, seedPlayers: true },
    logger: false,
    simulatorSeed: 7,
  });
  port = await app.listen();
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.ws.terminate();
  await app.close();
});

describe('REST', () => {
  const url = (path: string) => `http://127.0.0.1:${port}${path}`;

  it('Health und Snapshot', async () => {
    expect(await (await fetch(url('/api/health'))).json()).toEqual({ ok: true });
    const snap = (await (await fetch(url('/api/state'))).json()) as Snapshot;
    expect(snap.connection.level).toBe('green');
    expect(snap.players.map((p) => p.name)).toEqual(['Jonas', 'Lisa', 'Tom', 'Anna']);
    expect(snap.match).toBeNull();
  });

  it('Spieler anlegen, ändern, archivieren; der Browser bekommt die Änderung', async () => {
    const client = await newClient();
    await client.waitFor((m) => m.type === 'state');
    const before = client.messages.length;

    const created = await fetch(url('/api/players'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Maxi', callName: 'Maksi' }),
    });
    expect(created.status).toBe(201);
    const player = (await created.json()) as { id: string; callName: string };
    expect(player.callName).toBe('Maksi');
    await client.waitFor(
      (m) => m.type === 'state' && m.snapshot.players.some((p) => p.name === 'Maxi'),
    );
    expect(client.messages.length).toBeGreaterThan(before);

    const patched = await fetch(url(`/api/players/${player.id}`), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ color: '#abcdef' }),
    });
    expect(((await patched.json()) as { color: string }).color).toBe('#abcdef');

    const archived = await fetch(url(`/api/players/${player.id}/archive`), { method: 'POST' });
    expect(((await archived.json()) as { archivedAt: string | null }).archivedAt).not.toBeNull();
    const restored = await fetch(url(`/api/players/${player.id}/unarchive`), { method: 'POST' });
    expect(((await restored.json()) as { archivedAt: string | null }).archivedAt).toBeNull();

    const list = (await (await fetch(url('/api/players'))).json()) as unknown[];
    expect(list).toHaveLength(5);
  });

  it('weist ungültige Spielerdaten und unbekannte IDs ab', async () => {
    const post = (body: unknown) =>
      fetch(url('/api/players'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await post({ name: '' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    const patch = (id: string, body: unknown) =>
      fetch(url(`/api/players/${id}`), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await patch('nope', { name: 'X' })).status).toBe(404);
    expect((await patch('nope', { color: 'rot' })).status).toBe(400);
    expect((await fetch(url('/api/players/nope/archive'), { method: 'POST' })).status).toBe(404);
    expect((await fetch(url('/api/players/nope/unarchive'), { method: 'POST' })).status).toBe(404);
  });
});

describe('WebSocket', () => {
  it('schickt beim Verbinden den kompletten Stand', async () => {
    const client = await newClient();
    const first = await client.waitFor((m) => m.type === 'state');
    expect(first.type === 'state' && first.snapshot.players).toHaveLength(4);
  });

  it('spielt ein Spiel über Befehle und verteilt den Stand an alle Clients', async () => {
    const a = await newClient();
    const b = await newClient();
    await a.waitFor((m) => m.type === 'state');
    const playerIds = a.lastState().players.map((p) => p.id);

    a.send({
      id: 'c1',
      type: 'createMatch',
      playerIds: playerIds.slice(0, 2),
      config: { startScore: 301 },
    });
    await a.waitFor(isAck('c1'));
    await b.waitFor((m) => m.type === 'state' && m.snapshot.match !== null);
    expect(b.lastState().match?.state.config.startScore).toBe(301);

    a.send({ id: 'c2', type: 'simThrow', segment: { sector: 20, ring: 'T' } });
    await a.waitFor(isAck('c2'));
    await b.waitFor(
      (m) => m.type === 'state' && m.snapshot.match?.state.turns[0]?.darts.length === 1,
    );
    expect(b.lastState().match?.state.legPlayers[playerIds[0]!]?.remaining).toBe(241);

    a.send({ id: 'c3', type: 'simTakeout' });
    await a.waitFor(isAck('c3'));
    await b.waitFor(
      (m) => m.type === 'state' && m.snapshot.match?.state.activePlayerId === playerIds[1],
    );

    a.send({ id: 'c4', type: 'undo' });
    await a.waitFor(isAck('c4'));
    await b.waitFor(
      (m) => m.type === 'state' && m.snapshot.match?.state.activePlayerId === playerIds[0],
    );
  });

  it('meldet Fehler mit Code und Meldung, ohne die Verbindung zu beenden', async () => {
    const client = await newClient();
    await client.waitFor((m) => m.type === 'state');

    client.send({ id: 'e1', type: 'undo' });
    const noMatch = await client.waitFor(isError('e1'));
    expect(noMatch).toMatchObject({ code: 'no-match', message: 'Es läuft kein Spiel' });

    client.send({ id: 'e2', type: 'fliegen' });
    expect(await client.waitFor(isError('e2'))).toMatchObject({ code: 'bad-command' });

    client.send({ id: 'e3', type: 'simThrow', segment: { sector: 99, ring: 'T' } });
    expect(await client.waitFor(isError('e3'))).toMatchObject({ code: 'bad-command' });

    client.send('das ist kein JSON');
    await client.waitFor((m) => m.type === 'error' && m.code === 'bad-json');

    client.send('null');
    await client.waitFor(
      (m) => m.type === 'error' && m.code === 'bad-command' && m.id === undefined,
    );

    // Still alive: a valid command works.
    client.send({ id: 'ok', type: 'simTakeout' });
    await client.waitFor(isAck('ok'));
  });

  it('verweigert den Spielstart, wenn die Wurfquelle getrennt ist', async () => {
    const client = await newClient();
    await client.waitFor((m) => m.type === 'state');
    await app.sources.simulator!.stop();
    await client.waitFor((m) => m.type === 'state' && m.snapshot.connection.level === 'red');
    client.send({
      id: 's1',
      type: 'createMatch',
      playerIds: [client.lastState().players[0]!.id],
    });
    expect(await client.waitFor(isError('s1'))).toMatchObject({ code: 'not-ready' });
  });

  it('antwortet nur auf /ws, andere Upgrade-Pfade werden geschlossen', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/anderswo`);
    await new Promise<void>((resolve) => {
      ws.once('error', () => resolve());
      ws.once('close', () => resolve());
    });
    expect(ws.readyState).not.toBe(WebSocket.OPEN);
  });

  it('ein komplettes simuliertes Spiel mit Zufallswürfen endet', async () => {
    const client = await newClient();
    await client.waitFor((m) => m.type === 'state');
    const playerIds = client.lastState().players.map((p) => p.id);
    client.send({
      id: 'm',
      type: 'createMatch',
      playerIds: playerIds.slice(0, 3),
      config: { startScore: 101, outRule: 'single' },
    });
    await client.waitFor(isAck('m'));

    // Let the simulated players throw (22 mm scatter) and empty the board after three darts.
    for (let i = 0; i < 3000; i++) {
      const snap = app.service.snapshot();
      if (snap.match?.state.phase === 'finished') break;
      if (snap.match?.state.phase === 'awaiting-takeout')
        app.service.execute({ type: 'simTakeout' });
      else app.service.execute({ type: 'simRandom' });
    }
    const final = app.service.snapshot().match!.state;
    expect(final.phase).toBe('finished');
    expect(final.matchResult?.ranking).toHaveLength(3);
    expect(playerIds).toContain(final.matchResult?.winnerId);
    await client.waitFor((m) => m.type === 'state' && m.snapshot.match?.state.phase === 'finished');
  });
});

describe('WebSocket – Robustheit', () => {
  it('ein unerwarteter Fehler im Befehl wird als interner Fehler gemeldet', async () => {
    const client = await newClient();
    await client.waitFor((m) => m.type === 'state');
    const original = app.service.execute.bind(app.service);
    app.service.execute = () => {
      throw new Error('kaputt');
    };
    client.send({ id: 'x', type: 'undo' });
    expect(await client.waitFor(isError('x'))).toMatchObject({ code: 'internal' });
    app.service.execute = original;
    client.send({ id: 'y', type: 'simTakeout' });
    await client.waitFor(isAck('y'));
  });

  it('trennt Clients, die auf Pings nicht antworten, und zählt Clients', async () => {
    await app.close();
    app = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      heartbeatMs: 40,
    });
    port = await app.listen();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: false });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    const closed = new Promise<void>((resolve) => ws.once('close', () => resolve()));
    await Promise.race([
      closed,
      new Promise((_, reject) => setTimeout(() => reject(new Error('nicht getrennt')), 2000)),
    ]);
    expect(ws.readyState).toBe(WebSocket.CLOSED);
  });
});

describe('Start', () => {
  it('startet mit Autodarts auch ohne Zugangsdaten und meldet, was fehlt', async () => {
    const app = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'autodarts',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
    });
    await app.listen();
    const state = app.service.snapshot();
    expect(state.connection.level).toBe('red');
    expect(state.connection.components[0]?.detail).toMatch(/Zugangsdaten fehlen/);
    expect(state.simulator).toBe(false);
    await app.close();
  });
});

describe('gebaute Oberfläche', () => {
  it('liefert den Web-Ordner unter / aus, die API bleibt erreichbar', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wp-web-'));
    writeFileSync(join(dir, 'index.html'), '<title>Willy Pally</title>');
    const web = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      webDir: dir,
    });
    try {
      const page = await web.fastify.inject({ method: 'GET', url: '/' });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('Willy Pally');
      const health = await web.fastify.inject({ method: 'GET', url: '/api/health' });
      expect(health.json()).toEqual({ ok: true });
    } finally {
      await web.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('läuft auch ohne gebaute Oberfläche', async () => {
    const web = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      webDir: join(tmpdir(), 'wp-gibt-es-nicht'),
    });
    try {
      const page = await web.fastify.inject({ method: 'GET', url: '/' });
      expect(page.statusCode).toBe(404);
    } finally {
      await web.close();
    }
  });
});

describe('Sound-Packs', () => {
  it('listet Ordner mit manifest.json und liefert ihre Dateien aus', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wp-sounds-'));
    mkdirSync(join(dir, 'Retro'));
    writeFileSync(join(dir, 'Retro', 'manifest.json'), '{"events":{}}');
    writeFileSync(join(dir, 'Retro', 'a.wav'), 'RIFF');
    mkdirSync(join(dir, 'Leer'));
    const web = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      soundsDir: dir,
    });
    try {
      const list = await web.fastify.inject({ method: 'GET', url: '/api/sounds' });
      expect(list.json()).toEqual(['Retro']);
      const file = await web.fastify.inject({ method: 'GET', url: '/sounds/Retro/a.wav' });
      expect(file.statusCode).toBe(200);
      const escape = await web.fastify.inject({ method: 'GET', url: '/sounds/..%2F..%2Fx' });
      expect(escape.statusCode).toBeGreaterThanOrEqual(400);
    } finally {
      await web.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('meldet eine leere Liste, wenn es keinen Sound-Ordner gibt', async () => {
    const web = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      soundsDir: join(tmpdir(), 'wp-sounds-gibt-es-nicht'),
    });
    try {
      const list = await web.fastify.inject({ method: 'GET', url: '/api/sounds' });
      expect(list.json()).toEqual([]);
    } finally {
      await web.close();
    }
  });
});
