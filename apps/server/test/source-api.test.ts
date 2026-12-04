import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import { readSourceChoice, readStoredCredentials } from '../src/source-settings';
import type { SocketLike } from '../src/sources/autodarts-cloud';
import { testAutodartsConnection } from '../src/sources/autodarts-test';

const config = {
  host: '127.0.0.1',
  port: 0,
  source: 'simulator',
  devData: false,
  seedPlayers: false,
} as const;
const login = { email: 'a@b.de', password: 'geheim', boardId: 'board-1' };

const dirs: string[] = [];
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

async function start(extra: Partial<Parameters<typeof buildApp>[0]> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'wp-src-'));
  dirs.push(dataDir);
  const app = await buildApp({ config, logger: false, dataDir, ...extra });
  apps.push(app);
  await app.listen();
  return { app, dataDir };
}

describe('Wurfquelle in den Einstellungen', () => {
  it('startet mit dem Simulator und zeigt noch keine Zugangsdaten', async () => {
    const { app } = await start();
    const res = await app.fastify.inject('/api/source');
    expect(res.json()).toMatchObject({
      active: 'simulator',
      autodarts: { email: '', boardId: '', hasPassword: false, canSave: true },
    });
    expect(app.service.snapshot().simulator).toBe(true);
  });

  it('speichert die Zugangsdaten, ohne das Passwort zurückzugeben', async () => {
    const { app, dataDir } = await start();
    const res = await app.fastify.inject({
      method: 'PUT',
      url: '/api/source/autodarts',
      payload: login,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('geheim');
    expect(res.json().autodarts).toMatchObject({
      email: 'a@b.de',
      boardId: 'board-1',
      hasPassword: true,
    });
    expect(readStoredCredentials(dataDir)).toEqual(login);
  });

  it('behält das Passwort, wenn das Feld leer bleibt, und verlangt es beim ersten Mal', async () => {
    const { app, dataDir } = await start();
    const first = await app.fastify.inject({
      method: 'PUT',
      url: '/api/source/autodarts',
      payload: { ...login, password: '' },
    });
    expect(first.statusCode).toBe(400);
    expect(first.json().error).toMatch(/Passwort/);

    await app.fastify.inject({ method: 'PUT', url: '/api/source/autodarts', payload: login });
    await app.fastify.inject({
      method: 'PUT',
      url: '/api/source/autodarts',
      payload: { email: 'neu@b.de', password: '', boardId: 'board-2' },
    });
    expect(readStoredCredentials(dataDir)).toEqual({
      email: 'neu@b.de',
      password: 'geheim',
      boardId: 'board-2',
    });
  });

  it('wechselt zwischen Simulator und Autodarts, ohne den Server neu zu starten', async () => {
    const { app, dataDir } = await start();
    let res = await app.fastify.inject({
      method: 'PUT',
      url: '/api/source',
      payload: { active: 'autodarts' },
    });
    expect(res.json().active).toBe('autodarts');
    expect(readSourceChoice(dataDir)).toBe('autodarts');
    const state = app.service.snapshot();
    expect(state.simulator).toBe(false);
    expect(state.connection.components[0]).toMatchObject({ id: 'autodarts', connected: false });
    expect(state.connection.components[0]?.detail).toMatch(/Zugangsdaten fehlen/);
    expect(() => app.service.execute({ type: 'simTakeout' })).toThrow(/Simulator/);

    res = await app.fastify.inject({
      method: 'PUT',
      url: '/api/source',
      payload: { active: 'simulator' },
    });
    expect(res.json().active).toBe('simulator');
    expect(app.service.snapshot().connection.level).toBe('green');
    expect(app.service.snapshot().simulator).toBe(true);
  });

  it('merkt sich die Wahl für den nächsten Start', async () => {
    const { app, dataDir } = await start();
    await app.fastify.inject({
      method: 'PUT',
      url: '/api/source',
      payload: { active: 'autodarts' },
    });
    await app.close();
    apps.length = 0;
    const again = await buildApp({ config, logger: false, dataDir });
    apps.push(again);
    expect(again.sources.active).toBe('autodarts');
  });

  it('hat den Live-Mitschnitt nur, solange Autodarts verbunden werden kann', async () => {
    const { app } = await start();
    expect((await app.fastify.inject('/api/source/log')).json()).toBeNull();
    await app.fastify.inject({
      method: 'PUT',
      url: '/api/source',
      payload: { active: 'autodarts' },
    });
    expect((await app.fastify.inject('/api/source/log')).json()).toBeNull(); // ohne Zugangsdaten
    await app.fastify.inject({ method: 'PUT', url: '/api/source/autodarts', payload: login });
    expect((await app.fastify.inject('/api/source/log')).json()).toMatchObject({
      counts: { messages: 0 },
      recent: [],
    });
  });

  it('liefert den Mitschnitt als Textdatei', async () => {
    const { app } = await start();
    const res = await app.fastify.inject('/api/source/raw');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.body).toMatch(/Noch keine Nachrichten/);
  });

  it('lehnt eine unbekannte Quelle ab', async () => {
    const { app } = await start();
    const res = await app.fastify.inject({
      method: 'PUT',
      url: '/api/source',
      payload: { active: 'kamera' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('entfernt die Zugangsdaten wieder', async () => {
    const { app, dataDir } = await start();
    await app.fastify.inject({ method: 'PUT', url: '/api/source/autodarts', payload: login });
    const res = await app.fastify.inject({ method: 'DELETE', url: '/api/source/autodarts' });
    expect(res.json().autodarts.hasPassword).toBe(false);
    expect(readStoredCredentials(dataDir)).toBeNull();
  });

  it('testet die Verbindung mit den Angaben aus dem Formular, ohne sie zu speichern', async () => {
    const seen: unknown[] = [];
    const { app, dataDir } = await start({
      testConnection: async (credentials) => {
        seen.push(credentials);
        return { ok: true, detail: 'läuft' };
      },
    });
    const res = await app.fastify.inject({
      method: 'POST',
      url: '/api/source/autodarts/test',
      payload: login,
    });
    expect(res.json()).toEqual({ ok: true, detail: 'läuft' });
    expect(seen).toEqual([login]);
    expect(readStoredCredentials(dataDir)).toBeNull();
  });

  it('testet mit dem gespeicherten Passwort, wenn das Feld leer ist', async () => {
    const seen: unknown[] = [];
    const { app } = await start({
      testConnection: async (credentials) => {
        seen.push(credentials);
        return { ok: false, detail: 'nein' };
      },
    });
    await app.fastify.inject({ method: 'PUT', url: '/api/source/autodarts', payload: login });
    await app.fastify.inject({
      method: 'POST',
      url: '/api/source/autodarts/test',
      payload: { ...login, password: '' },
    });
    expect(seen).toEqual([login]);
  });

  it('meldet fehlende Angaben beim Test', async () => {
    const { app } = await start();
    const res = await app.fastify.inject({
      method: 'POST',
      url: '/api/source/autodarts/test',
      payload: { email: '', password: 'x', boardId: 'b' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/E-Mail/);
  });

  it('legt die Datei nur im Datenordner ab (nie in der Datenbank)', async () => {
    const { app, dataDir } = await start();
    await app.fastify.inject({ method: 'PUT', url: '/api/source/autodarts', payload: login });
    expect(readFileSync(join(dataDir, 'autodarts.json'), 'utf8')).toContain('geheim');
    expect(JSON.stringify(app.settings.all())).not.toContain('geheim');
  });
});

describe('Verbindungstest', () => {
  class FakeSocket implements SocketLike {
    private handlers: Record<string, ((...args: never[]) => void)[]> = {};
    closed = false;
    on(event: string, listener: (...args: never[]) => void): this {
      (this.handlers[event] ??= []).push(listener);
      return this;
    }
    send(): void {}
    close(): void {
      this.closed = true;
    }
    emit(event: string): void {
      for (const handler of this.handlers[event] ?? []) handler();
    }
  }

  const reply = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  it('meldet Erfolg, sobald der Board-Kanal steht, und trennt wieder', async () => {
    const socket = new FakeSocket();
    const result = await testAutodartsConnection(login, {
      fetch: ((url: string) =>
        String(url).endsWith('/login')
          ? reply({ access_token: 'a', refresh_token: 'r', expires_in: 900 })
          : reply({ code: 'c' })) as typeof fetch,
      createSocket: () => {
        setTimeout(() => socket.emit('open'), 0);
        return socket;
      },
    });
    expect(result.ok).toBe(true);
    expect(socket.closed).toBe(true);
  });

  it('erklärt eine abgelehnte Anmeldung', async () => {
    const result = await testAutodartsConnection(login, {
      fetch: (() => reply({}, 401)) as typeof fetch,
      createSocket: () => new FakeSocket(),
    });
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/E-Mail oder Passwort/);
  });

  it('gibt nach der Zeitgrenze auf', async () => {
    const result = await testAutodartsConnection(login, {
      timeoutMs: 20,
      fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
      createSocket: () => new FakeSocket(),
    });
    expect(result).toMatchObject({ ok: false });
    expect(result.detail).toMatch(/Keine Antwort/);
  });
});
