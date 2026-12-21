import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { App } from '../src/app';
import { compareVersions, parseVersion, Updater } from '../src/updater';

const REPO = 'jns25/dart_software';
const BASE = `https://github.com/${REPO}/releases/download`;
const ZIP_BYTES = Buffer.from('pretend this is a zip');
const ZIP_HASH = createHash('sha256').update(ZIP_BYTES).digest('hex');

function release(version: string, overrides: Record<string, unknown> = {}) {
  const zip = `WillyPally-${version}-win-x64.zip`;
  return {
    tag_name: `v${version}`,
    body: 'Neu: Updates',
    assets: [
      { name: zip, browser_download_url: `${BASE}/v${version}/${zip}`, size: ZIP_BYTES.length },
      { name: `${zip}.sha256`, browser_download_url: `${BASE}/v${version}/${zip}.sha256` },
    ],
    ...overrides,
  };
}

/** A fetch that answers the release API, the checksum file and the zip. */
function fakeFetch(options: {
  latest?: unknown;
  status?: number;
  hash?: string;
  throwError?: boolean;
}): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    if (options.throwError) throw new Error('offline');
    if (url.endsWith('/releases/latest')) {
      if (options.status && options.status !== 200) {
        return new Response('{}', { status: options.status });
      }
      return new Response(JSON.stringify(options.latest), { status: 200 });
    }
    if (url.endsWith('.sha256')) {
      return new Response(`${options.hash ?? ZIP_HASH}  WillyPally.zip\n`, { status: 200 });
    }
    return new Response(ZIP_BYTES, {
      status: 200,
      headers: { 'content-length': String(ZIP_BYTES.length) },
    });
  }) as typeof fetch;
}

const dirs: string[] = [];
const apps: App[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wp-upd-'));
  dirs.push(dir);
  return dir;
}

/** Pretends to unpack a release: writes the files a real package carries. */
function extractFake(version: string, skip?: string) {
  return async (_zip: string, into: string) => {
    const root = join(into, 'WillyPally');
    mkdirSync(join(root, 'app'), { recursive: true });
    mkdirSync(join(root, 'node'), { recursive: true });
    if (skip !== 'server') writeFileSync(join(root, 'app/server.mjs'), '// server');
    writeFileSync(join(root, 'app/package.json'), JSON.stringify({ version }));
    writeFileSync(join(root, 'node/node.exe'), 'node');
  };
}

async function settled(updater: Updater): Promise<void> {
  await vi.waitFor(() => expect(updater.busy).toBe(false));
}

describe('Versionsvergleich', () => {
  it('liest Versionen mit und ohne v und vergleicht Zahl für Zahl', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.10.0')).toEqual([1, 10, 0]);
    expect(parseVersion('banane')).toBeNull();
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
    expect(compareVersions('x', '1.0.0')).toBe(0);
  });
});

describe('Update-Prüfung', () => {
  it('meldet keine Fehlermeldung, solange noch kein Release veröffentlicht wurde (404)', async () => {
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ status: 404 }),
    });
    const view = await updater.check();
    expect(view).toMatchObject({ available: false, latest: null, checkError: null });
    expect(view.checkedAt).not.toBeNull();
  });

  it('erkennt eine neuere Version samt Hinweisen', async () => {
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
    });
    const view = await updater.check();
    expect(view).toMatchObject({ available: true, latest: '0.3.0', notes: 'Neu: Updates' });
  });

  it('kennt gleiche und ältere Versionen als „aktuell“', async () => {
    for (const version of ['0.2.0', '0.1.0']) {
      const updater = new Updater({
        current: '0.2.0',
        repo: REPO,
        fetchImpl: fakeFetch({ latest: release(version) }),
      });
      expect((await updater.check()).available).toBe(false);
    }
  });

  it('meldet ein Release ohne Paket oder ohne Prüfsumme als Problem, nicht als Update', async () => {
    const noZip = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ latest: release('0.3.0', { assets: [] }) }),
    });
    expect(await noZip.check()).toMatchObject({
      available: false,
      checkError: expect.stringContaining('kein Windows-Paket'),
    });

    const only = release('0.3.0').assets[0];
    const noSum = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ latest: release('0.3.0', { assets: [only] }) }),
    });
    expect(await noSum.check()).toMatchObject({
      available: false,
      checkError: expect.stringContaining('Prüfsumme'),
    });
  });

  it('übersteht fehlendes Netz und GitHub-Fehler ohne Absturz', async () => {
    const offline = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ throwError: true }),
    });
    expect((await offline.check()).checkError).toContain('Keine Verbindung');
    const limited = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ status: 403 }),
    });
    expect((await limited.check()).checkError).toContain('zu viele Anfragen');
  });

  it('fragt bei kurz hintereinander folgenden Prüfungen nur einmal nach', async () => {
    const fetchImpl = vi.fn(fakeFetch({ latest: release('0.3.0') }));
    const updater = new Updater({ current: '0.2.0', repo: REPO, fetchImpl });
    await Promise.all([updater.check(), updater.check()]);
    await updater.check();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await updater.check(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('Update einspielen', () => {
  it('lädt, prüft die Prüfsumme, entpackt und bittet um den Neustart', async () => {
    const installDir = tempDir();
    const requestRestart = vi.fn();
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir,
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
      extract: extractFake('0.3.0'),
      requestRestart,
    });
    await updater.check();
    expect(updater.start().phase).toBe('downloading');
    await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledTimes(1));
    expect(updater.view()).toMatchObject({ phase: 'restarting', progress: 1, installError: null });
    expect(existsSync(join(installDir, 'update/staging/WillyPally/app/server.mjs'))).toBe(true);
  });

  it('verwirft ein Paket mit falscher Prüfsumme und startet nicht neu', async () => {
    const installDir = tempDir();
    const requestRestart = vi.fn();
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir,
      fetchImpl: fakeFetch({ latest: release('0.3.0'), hash: 'a'.repeat(64) }),
      extract: extractFake('0.3.0'),
      requestRestart,
    });
    await updater.check();
    updater.start();
    await vi.waitFor(() => expect(updater.view().phase).toBe('error'));
    expect(updater.view().installError).toContain('Prüfsumme');
    expect(requestRestart).not.toHaveBeenCalled();
    expect(existsSync(join(installDir, 'update'))).toBe(false);
  });

  it('weist unvollständige Pakete und falsche Versionen zurück', async () => {
    for (const [extract, expected] of [
      [extractFake('0.3.0', 'server'), 'unvollständig'],
      [extractFake('0.9.9'), 'Version 0.9.9'],
    ] as const) {
      const requestRestart = vi.fn();
      const updater = new Updater({
        current: '0.2.0',
        repo: REPO,
        installDir: tempDir(),
        fetchImpl: fakeFetch({ latest: release('0.3.0') }),
        extract,
        requestRestart,
      });
      await updater.check();
      updater.start();
      await vi.waitFor(() => expect(updater.view().phase).toBe('error'));
      expect(updater.view().installError).toContain(expected);
      expect(requestRestart).not.toHaveBeenCalled();
    }
  });

  it('nimmt nur Download-Links dieses Projekts an', async () => {
    const evil = release('0.3.0');
    evil.assets[0]!.browser_download_url = 'https://example.com/WillyPally-0.3.0-win-x64.zip';
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir: tempDir(),
      fetchImpl: fakeFetch({ latest: evil }),
      extract: extractFake('0.3.0'),
    });
    await updater.check();
    updater.start();
    await vi.waitFor(() => expect(updater.view().phase).toBe('error'));
    expect(updater.view().installError).toContain('gehört nicht zum Projekt');
  });

  it('verweigert das Aktualisieren ohne Programmpaket, ohne Update und doppelt', async () => {
    const dev = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
    });
    await dev.check();
    expect(dev.view().canInstall).toBe(false);
    expect(() => dev.start()).toThrow('Entwicklungsumgebung');

    const current = new Updater({
      current: '0.3.0',
      repo: REPO,
      installDir: tempDir(),
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
    });
    await current.check();
    expect(() => current.start()).toThrow('kein neueres Update');

    const twice = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir: tempDir(),
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
      extract: extractFake('0.3.0'),
    });
    await twice.check();
    twice.start();
    expect(() => twice.start()).toThrow('läuft schon');
    await vi.waitFor(() => expect(twice.view().phase).toBe('restarting'));
  });
});

describe('Update-Routen', () => {
  async function start(updater?: Updater) {
    const app = await buildApp({
      config: {
        host: '127.0.0.1',
        port: 0,
        source: 'simulator',
        devData: false,
        seedPlayers: false,
      },
      logger: false,
      updater,
    });
    apps.push(app);
    return app;
  }

  it('melden „nicht eingerichtet“, wenn es keinen Updater gibt', async () => {
    const app = await start();
    expect((await app.fastify.inject('/api/update')).statusCode).toBe(501);
  });

  it('prüfen auf Abruf und liefern den Stand samt Einstellung', async () => {
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
    });
    const app = await start(updater);
    const checked = await app.fastify.inject({ method: 'POST', url: '/api/update/check' });
    expect(checked.json()).toMatchObject({ available: true, latest: '0.3.0', autoCheck: true });
    app.settings.setMany({ updateCheck: false });
    const view = (await app.fastify.inject('/api/update')).json();
    expect(view.autoCheck).toBe(false);
  });

  it('lehnen das Aktualisieren ab, solange ein Spiel läuft', async () => {
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir: tempDir(),
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
      extract: extractFake('0.3.0'),
    });
    const app = await start(updater);
    await app.fastify.inject({ method: 'POST', url: '/api/update/check' });
    await app.listen();
    const ids = ['Anna', 'Bert'].map((name) => app.players.create({ name }).id);
    app.service.execute({
      type: 'createMatch',
      playerIds: ids,
      config: {
        startScore: 501,
        inRule: 'straight',
        outRule: 'double',
        legsToWin: 1,
        setsToWin: null,
        continuePlaying: false,
        roundLimit: null,
        startOrder: 'fixed',
        seed: 0,
      },
    } as never);
    const refused = await app.fastify.inject({ method: 'POST', url: '/api/update/install' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toContain('Spiel');
    expect(updater.busy).toBe(false);
  });

  it('starten das Update, wenn kein Spiel läuft', async () => {
    const requestRestart = vi.fn();
    const updater = new Updater({
      current: '0.2.0',
      repo: REPO,
      installDir: tempDir(),
      fetchImpl: fakeFetch({ latest: release('0.3.0') }),
      extract: extractFake('0.3.0'),
      requestRestart,
    });
    const app = await start(updater);
    await app.fastify.inject({ method: 'POST', url: '/api/update/check' });
    const started = await app.fastify.inject({ method: 'POST', url: '/api/update/install' });
    expect(started.statusCode).toBe(202);
    await settled(updater).catch(() => undefined);
    await vi.waitFor(() => expect(requestRestart).toHaveBeenCalled());
  });
});
