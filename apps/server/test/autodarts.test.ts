import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CREDENTIALS_FILE,
  credentialsFromEnv,
  deleteCredentials,
  readSourceChoice,
  readStoredCredentials,
  saveCredentials,
  saveSourceChoice,
} from '../src/source-settings';
import { AutodartsCloudSource } from '../src/sources/autodarts-cloud';
import type { SocketLike } from '../src/sources/autodarts-cloud';
import { parseAutodartsMessage, segmentOf } from '../src/sources/autodarts-messages';
import type { DartInput } from '../src/sources/types';

const creds = { email: 'a@b.de', password: 'geheim', boardId: 'board-1' };

describe('segmentOf', () => {
  it('übersetzt die Autodarts-Felder', () => {
    const t20 = { segment: { name: 'T20', number: 20, bed: 'Triple', multiplier: 3 } };
    expect(segmentOf(t20)).toEqual({ sector: 20, ring: 'T' });
    expect(segmentOf({ segment: { name: 'D8', number: 8, bed: 'Double', multiplier: 2 } })).toEqual(
      { sector: 8, ring: 'D' },
    );
    expect(
      segmentOf({ segment: { name: 'S5', number: 5, bed: 'SingleOuter', multiplier: 1 } }),
    ).toEqual({ sector: 5, ring: 'S' });
    expect(
      segmentOf({ segment: { name: '25', number: 25, bed: 'SingleBull', multiplier: 1 } }),
    ).toEqual({ sector: 25, ring: 'SB' });
    expect(
      segmentOf({ segment: { name: 'Bull', number: 25, bed: 'DoubleBull', multiplier: 2 } }),
    ).toEqual({ sector: 25, ring: 'DB' });
    expect(
      segmentOf({ segment: { name: 'Outside', number: 0, bed: 'Outside', multiplier: 0 } }),
    ).toEqual({ sector: 0, ring: 'MISS' });
  });

  it('versteht auch nur den Kurznamen und lehnt Unsinn ab', () => {
    expect(segmentOf({ segment: { name: 'T19' } })).toEqual({ sector: 19, ring: 'T' });
    expect(segmentOf({ segment: { name: 'X99' } })).toBeNull();
    expect(segmentOf(null)).toBeNull();
    expect(segmentOf('T20')).toBeNull();
  });
});

describe('parseAutodartsMessage', () => {
  const dart = { id: 'x1', segment: { name: 'T20', number: 20, bed: 'Triple', multiplier: 3 } };

  it('erkennt Würfe im Board-Zustand und im Spielzustand', () => {
    expect(
      parseAutodartsMessage({
        channel: 'autodarts.boards',
        topic: 'b.state',
        data: { throws: [dart] },
      }),
    ).toEqual([{ type: 'throw', id: 'board:x1', segment: { sector: 20, ring: 'T' } }]);
    expect(
      parseAutodartsMessage({
        channel: 'autodarts.matches',
        topic: 'm.state',
        data: { turns: [{ throws: [dart] }] },
      }),
    ).toEqual([{ type: 'throw', id: 'turn0:x1', segment: { sector: 20, ring: 'T' } }]);
  });

  it('liest Würfe aus den Board-Events, wie sie am echten Board ankommen', () => {
    const real = (n: number, x: number, segment: object) => ({
      channel: 'autodarts.boards',
      topic: '9e04.events',
      data: {
        boardId: '9e04',
        event: 'Throw detected',
        throw: { coords: { x, y: 0.5 }, segment },
        throwNumber: n,
      },
    });
    const first = parseAutodartsMessage(
      real(1, 0.07, { bed: 'SingleInner', multiplier: 1, name: 'S5', number: 5 }),
    );
    expect(first).toEqual([
      { type: 'throw', id: expect.any(String), segment: { sector: 5, ring: 'S' } },
    ]);
    const miss = parseAutodartsMessage(
      real(2, 0.02, { bed: 'Outside', multiplier: 0, name: 'M20', number: 20 }),
    );
    expect(miss).toMatchObject([{ type: 'throw', segment: { ring: 'MISS' } }]);
    // The same throw number in the next round is a different dart.
    const again = parseAutodartsMessage(
      real(1, 0.17, { bed: 'SingleOuter', multiplier: 1, name: 'S1', number: 1 }),
    );
    expect((first[0] as { id: string }).id).not.toBe((again[0] as { id: string }).id);
    // The state message only counts darts; it carries no throw of its own.
    expect(
      parseAutodartsMessage({
        channel: 'autodarts.boards',
        topic: '9e04.state',
        data: { connected: true, event: 'Throw detected', numThrows: 1, status: 'Throw' },
      }),
    ).toEqual([]);
  });

  it('erkennt Takeout und Spielstart/-ende', () => {
    const events = (event: string) =>
      parseAutodartsMessage({ channel: 'autodarts.boards', topic: 'b.events', data: { event } });
    expect(events('Takeout started')).toEqual([{ type: 'takeout-started' }]);
    expect(events('Takeout finished')).toEqual([{ type: 'takeout-finished' }]);
    expect(events('Manual reset')).toEqual([]);
    const match = (event: string) =>
      parseAutodartsMessage({
        channel: 'autodarts.matches',
        topic: 'b.matches',
        data: { event, id: 'm1' },
      });
    expect(match('start')).toEqual([{ type: 'match-started', matchId: 'm1' }]);
    expect(match('finish')).toEqual([{ type: 'match-ended', matchId: 'm1' }]);
  });

  it('ignoriert alles Unbekannte ohne Absturz', () => {
    for (const raw of [
      null,
      'text',
      5,
      [],
      {},
      { data: 5 },
      { topic: 'b.state', data: { throws: 'kaputt' } },
    ]) {
      expect(parseAutodartsMessage(raw)).toEqual([]);
    }
  });
});

class FakeSocket {
  handlers: Record<string, (...args: unknown[]) => void> = {};
  sent: string[] = [];
  closed = false;
  on(event: string, listener: (...args: never[]) => void): this {
    this.handlers[event] = listener as (...args: unknown[]) => void;
    return this;
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
    this.handlers.close?.();
  }
  emitOpen(): void {
    this.handlers.open?.();
  }
  emitJson(value: unknown): void {
    this.handlers.message?.(JSON.stringify(value));
  }
}

function setup(fetchImpl?: typeof fetch) {
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const http =
    fetchImpl ??
    (vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({
        url: u,
        body: init?.body ? JSON.parse(init.body as string) : null,
        auth: new Headers(init?.headers).get('authorization'),
      });
      if (u.endsWith('/login') || u.endsWith('/refresh')) {
        return Response.json({ access_token: 'acc', refresh_token: 'ref', expires_in: 900 });
      }
      return Response.json({ code: 'ticket-1' });
    }) as unknown as typeof fetch);
  const raw: string[] = [];
  const source = new AutodartsCloudSource({
    credentials: creds,
    fetch: http,
    createSocket: (url) => {
      urls.push(url);
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as SocketLike;
    },
    onRaw: (text) => raw.push(text),
    retry: { firstMs: 1000, maxMs: 4000 },
  });
  const darts: DartInput[] = [];
  let cleared = 0;
  source.on('dart', (d) => darts.push(d));
  source.on('board-cleared', () => (cleared += 1));
  return { source, sockets, urls, calls, darts, raw, cleared: () => cleared };
}

const flush = () => vi.advanceTimersByTimeAsync(10);

afterEach(() => vi.useRealTimers());

describe('AutodartsCloudSource', () => {
  it('meldet sich an, holt ein Ticket und abonniert das Board', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    expect(t.calls[0]).toMatchObject({
      url: 'https://api.autodarts.com/auth/v1/login',
      body: { username: 'a@b.de', password: 'geheim', client_id: 'autodarts-play' },
    });
    expect(t.calls[1]).toMatchObject({
      url: 'https://play.ws.autodarts.com/ms/v0/tickets',
      auth: 'Bearer acc',
    });
    expect(t.urls[0]).toBe('wss://play.ws.autodarts.com/ms/v0/subscribe?code=ticket-1');
    expect(t.source.status().connected).toBe(false);
    t.sockets[0]!.emitOpen();
    expect(t.source.status()).toMatchObject({ connected: true, detail: 'Verbunden mit Autodarts' });
    expect(t.sockets[0]!.sent.map((s) => JSON.parse(s).topic)).toEqual([
      'board-1.events',
      'board-1.state',
      'board-1.matches',
    ]);
    await t.source.stop();
  });

  it('gibt jeden Dart nur einmal weiter und ignoriert die Autodarts-Nummerierung', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    const socket = t.sockets[0]!;
    socket.emitOpen();
    const throwMsg = (id: string, name: string, number: number, multiplier: number) => ({
      channel: 'autodarts.boards',
      topic: 'board-1.state',
      data: { numThrows: 99, throws: [{ id, segment: { name, number, bed: 'x', multiplier } }] },
    });
    socket.emitJson(throwMsg('a', 'T20', 20, 3));
    socket.emitJson(throwMsg('a', 'T20', 20, 3)); // the same state again
    socket.emitJson(throwMsg('b', 'S1', 1, 1));
    expect(t.darts.map((d) => d.segment)).toEqual([
      { sector: 20, ring: 'T' },
      { sector: 1, ring: 'S' },
    ]);
    expect(t.darts[0]).toMatchObject({ source: 'autodarts' });
    expect(t.raw).toHaveLength(3);
    await t.source.stop();
  });

  it('führt Buch über die eingegangenen Nachrichten für den Live-Mitschnitt', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    const socket = t.sockets[0]!;
    socket.emitOpen();
    socket.emitJson({
      channel: 'autodarts.boards',
      topic: 'board-1.state',
      data: {
        throws: [{ id: 'a', segment: { name: 'T20', number: 20, bed: 'x', multiplier: 3 } }],
      },
    });
    socket.emitJson({ channel: 'irgendwas', topic: 'x', data: {} });
    socket.handlers.message?.('kein json');
    const { counts, recent } = t.source.diagnostics();
    expect(counts).toEqual({ messages: 3, throws: 1, takeouts: 0, ignored: 2 });
    expect(recent.map((r) => r.kind)).toEqual(['wurf', 'ignoriert', 'kein JSON']);
    for (let i = 0; i < 40; i += 1) socket.emitJson({ n: i });
    expect(t.source.diagnostics().recent).toHaveLength(30);
    await t.source.stop();
  });

  it('meldet, wenn das Autodarts-Spiel zu Ende ist, und nimmt es mit dem nächsten Wurf zurück', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    const socket = t.sockets[0]!;
    socket.emitOpen();
    socket.emitJson({
      channel: 'autodarts.boards',
      topic: 'board-1.matches',
      data: { event: 'finish', id: 'm1' },
    });
    expect(t.source.status().detail).toMatch(/Spiel ist zu Ende/);
    socket.emitJson({
      channel: 'autodarts.boards',
      topic: 'board-1.state',
      data: { throws: [{ id: 'z', segment: { name: 'S5', number: 5, bed: 'x', multiplier: 1 } }] },
    });
    expect(t.source.status().detail).toBe('Verbunden mit Autodarts');
    await t.source.stop();
  });

  it('meldet pro Takeout genau einmal „Board geleert“ und nur nach Darts', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    const socket = t.sockets[0]!;
    socket.emitOpen();
    const takeout = {
      channel: 'autodarts.boards',
      topic: 'board-1.events',
      data: { event: 'Takeout finished' },
    };
    socket.emitJson(takeout); // nothing on the board
    expect(t.cleared()).toBe(0);
    socket.emitJson({
      channel: 'autodarts.boards',
      topic: 'board-1.state',
      data: { throws: [{ id: 'a', segment: { name: 'S1', number: 1, multiplier: 1 } }] },
    });
    socket.emitJson(takeout);
    socket.emitJson(takeout); // announced twice
    expect(t.cleared()).toBe(1);
    await t.source.stop();
  });

  it('wiederholt nach einem Abbruch mit wachsenden Wartezeiten', async () => {
    vi.useFakeTimers();
    const t = setup();
    await t.source.start();
    await flush();
    expect(t.sockets).toHaveLength(1);
    t.sockets[0]!.emitOpen();
    t.sockets[0]!.close();
    expect(t.source.status()).toMatchObject({ connected: false });
    expect(t.source.status().detail).toMatch(/in 1 s/);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.sockets).toHaveLength(2);
    t.sockets[1]!.close(); // never opened: the wait grows
    expect(t.source.status().detail).toMatch(/in 2 s/);
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.sockets).toHaveLength(3);
    t.sockets[2]!.emitOpen();
    expect(t.source.status().connected).toBe(true);
    await t.source.stop();
    expect(t.source.status().connected).toBe(false);
  });

  it('zeigt einen falschen Login verständlich an und versucht es weiter', async () => {
    vi.useFakeTimers();
    const t = setup((async () => new Response('no', { status: 401 })) as unknown as typeof fetch);
    await t.source.start();
    await flush();
    expect(t.source.status().connected).toBe(false);
    expect(t.source.status().detail).toMatch(/Anmeldung bei Autodarts fehlgeschlagen \(HTTP 401\)/);
    expect(t.sockets).toHaveLength(0);
    await t.source.stop();
  });

  it('folgt dem Dummy-Spiel von Autodarts und meldet dessen Ende', async () => {
    const t = setup();
    await t.source.start();
    await vi.waitFor(() => expect(t.sockets).toHaveLength(1));
    const socket = t.sockets[0]!;
    socket.emitOpen();
    let ended = 0;
    t.source.on('source-game-ended', () => (ended += 1));
    socket.emitJson({
      channel: 'autodarts.matches',
      topic: 'board-1.matches',
      data: { event: 'start', id: 'm1' },
    });
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({ type: 'subscribe', topic: 'm1.state' });
    socket.emitJson({
      channel: 'autodarts.matches',
      topic: 'board-1.matches',
      data: { event: 'finish', id: 'm1' },
    });
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({
      type: 'unsubscribe',
      topic: 'm1.state',
    });
    expect(ended).toBe(1);
    await t.source.stop();
  });
});

describe('Zugangsdaten und Quellenwahl im Datenordner', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
  const dir = () => {
    const d = mkdtempSync(join(tmpdir(), 'wp-cred-'));
    dirs.push(d);
    return d;
  };

  it('speichert, liest und löscht die Zugangsdaten', () => {
    const d = join(dir(), 'neu');
    expect(readStoredCredentials(d)).toBeNull();
    saveCredentials(d, creds);
    expect(readStoredCredentials(d)).toEqual(creds);
    deleteCredentials(d);
    expect(readStoredCredentials(d)).toBeNull();
  });

  it('liest die von Hand angelegte Datei', () => {
    const d = dir();
    writeFileSync(join(d, CREDENTIALS_FILE), JSON.stringify(creds));
    expect(readStoredCredentials(d)).toEqual(creds);
  });

  it('behandelt kaputte oder unvollständige Dateien wie "nicht vorhanden"', () => {
    const d = dir();
    writeFileSync(join(d, CREDENTIALS_FILE), '{kaputt');
    expect(readStoredCredentials(d)).toBeNull();
    writeFileSync(join(d, CREDENTIALS_FILE), JSON.stringify({ email: 'a' }));
    expect(readStoredCredentials(d)).toBeNull();
  });

  it('merkt sich die gewählte Quelle', () => {
    const d = dir();
    expect(readSourceChoice(d)).toBeNull();
    saveSourceChoice(d, 'autodarts');
    expect(readSourceChoice(d)).toBe('autodarts');
  });

  it('bevorzugt die Umgebung', () => {
    expect(credentialsFromEnv({})).toBeNull();
    expect(
      credentialsFromEnv({
        WP_AUTODARTS_EMAIL: 'x@y.de',
        WP_AUTODARTS_PASSWORD: 'p',
        WP_AUTODARTS_BOARD_ID: 'b',
      }),
    ).toEqual({ email: 'x@y.de', password: 'p', boardId: 'b' });
  });
});
