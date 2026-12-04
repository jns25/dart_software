import { describe, expect, it } from 'vitest';
import { defaultDataDir, loadConfig } from '../src/config';
import { ConnectionMonitor } from '../src/connection';
import { MemoryEventStore } from '../src/event-store';
import { PlayerRegistry, PLAYER_COLORS } from '../src/players';
import { SimulatorSource } from '../src/sources/simulator';

describe('loadConfig', () => {
  it('hat sichere Standardwerte', () => {
    expect(loadConfig({})).toEqual({
      host: '127.0.0.1',
      port: 4410,
      source: 'autodarts',
      devData: false,
      seedPlayers: true,
    });
  });

  it('liest die Umgebung', () => {
    expect(
      loadConfig({
        WP_HOST: '0.0.0.0',
        WP_PORT: '5000',
        WP_SOURCE: 'autodarts',
        WP_SEED_PLAYERS: '0',
      }),
    ).toEqual({
      host: '0.0.0.0',
      port: 5000,
      source: 'autodarts',
      devData: false,
      seedPlayers: false,
    });
  });

  it('lehnt unsinnige Werte ab', () => {
    expect(() => loadConfig({ WP_PORT: 'abc' })).toThrow();
    expect(() => loadConfig({ WP_PORT: '70000' })).toThrow();
    expect(() => loadConfig({ WP_SOURCE: 'kamera' })).toThrow();
  });
});

describe('defaultDataDir', () => {
  it('nimmt WP_DATA_DIR, sonst den Plattform-Standard außerhalb des Programmordners', () => {
    expect(defaultDataDir({ WP_DATA_DIR: 'X:/daten' }, 'win32', 'C:/Users/a')).toBe('X:/daten');
    expect(
      defaultDataDir({ APPDATA: 'C:/Users/a/AppData/Roaming' }, 'win32', 'C:/Users/a'),
    ).toMatch(/WillyPally$/);
    expect(defaultDataDir({}, 'win32', '/home/a')).toMatch(/AppData.Roaming.WillyPally$/);
    expect(defaultDataDir({}, 'linux', '/home/a')).toMatch(/\.local.share.willy-pally$/);
    expect(defaultDataDir({ XDG_DATA_HOME: '/x' }, 'linux', '/home/a')).toMatch(/willy-pally$/);
  });
});

describe('ConnectionMonitor', () => {
  it('grün, gelb, rot', async () => {
    const a = new SimulatorSource();
    const b = new SimulatorSource();
    const monitor = new ConnectionMonitor([a, b]);
    expect(monitor.view()).toMatchObject({ level: 'red', canStart: false });
    await a.start();
    expect(monitor.view()).toMatchObject({ level: 'yellow', canStart: false });
    expect(monitor.view().reason).toContain('Nicht verbunden');
    await b.start();
    expect(monitor.view()).toMatchObject({ level: 'green', canStart: true, reason: null });
    expect(monitor.view().components.map((c) => c.connected)).toEqual([true, true]);
  });

  it('ohne Quellen ist es rot', () => {
    const view = new ConnectionMonitor([]).view();
    expect(view).toMatchObject({
      level: 'red',
      canStart: false,
      reason: 'Keine Wurfquelle konfiguriert',
    });
  });
});

describe('PlayerRegistry', () => {
  it('legt Spieler mit Ansagename und Farbe an', () => {
    const r = new PlayerRegistry(
      () => new Date('2026-12-04T10:00:00Z'),
      () => 'id-1',
    );
    const p = r.create({ name: 'Jonas' });
    expect(p).toEqual({
      id: 'id-1',
      name: 'Jonas',
      callName: 'Jonas',
      color: PLAYER_COLORS[0],
      createdAt: '2026-12-04T10:00:00.000Z',
      archivedAt: null,
    });
    expect(r.get('id-1')).toEqual(p);
    expect(r.get('nope')).toBeUndefined();
  });

  it('vergibt reihum Farben, auch über die Palette hinaus', () => {
    let n = 0;
    const r = new PlayerRegistry(undefined, () => `p${n++}`);
    for (let i = 0; i < PLAYER_COLORS.length + 2; i++) r.create({ name: `S${i}` });
    expect(r.get(`p${PLAYER_COLORS.length}`)?.color).toBe(PLAYER_COLORS[0]);
  });

  it('ändert Namen; der Ansagename folgt, solange er dem Namen entspricht', () => {
    const r = new PlayerRegistry(undefined, () => 'x');
    r.create({ name: 'Jon' });
    expect(r.update('x', { name: 'Jonas' })).toMatchObject({ name: 'Jonas', callName: 'Jonas' });
    expect(r.update('x', { callName: 'Johnas', color: '#112233' })).toMatchObject({
      name: 'Jonas',
      callName: 'Johnas',
      color: '#112233',
    });
    expect(r.update('x', { name: 'Jo' })).toMatchObject({ name: 'Jo', callName: 'Johnas' });
    expect(r.update('nope', { name: 'X' })).toBeUndefined();
  });

  it('archiviert statt zu löschen', () => {
    const r = new PlayerRegistry(undefined, () => 'x');
    r.create({ name: 'Jonas' });
    expect(r.setArchived('x', true)?.archivedAt).not.toBeNull();
    expect(r.list(false)).toHaveLength(0);
    expect(r.list()).toHaveLength(1);
    expect(r.setArchived('x', false)?.archivedAt).toBeNull();
    expect(r.setArchived('nope', true)).toBeUndefined();
  });
});

describe('MemoryEventStore', () => {
  it('vergibt fortlaufende seq pro Match und trennt Matches', () => {
    const store = new MemoryEventStore(() => new Date('2026-12-04T10:00:00Z'));
    const a1 = store.append('a', { type: 'BoardCleared' });
    const a2 = store.append('a', { type: 'BoardCleared' });
    const b1 = store.append('b', { type: 'BoardCleared' });
    expect([a1.seq, a2.seq, b1.seq]).toEqual([1, 2, 1]);
    expect(a1.createdAt).toBe('2026-12-04T10:00:00.000Z');
    expect(store.list('a')).toHaveLength(2);
    expect(store.list('none')).toEqual([]);
  });

  it('list liefert eine Kopie', () => {
    const store = new MemoryEventStore();
    store.append('a', { type: 'BoardCleared' });
    store.list('a').pop();
    expect(store.list('a')).toHaveLength(1);
  });
});
