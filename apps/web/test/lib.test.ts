import { reduce, x01ConfigSchema } from '@willy-pally/engine';
import type { GameEvent, TurnRecord } from '@willy-pally/engine';
import { describe, expect, it } from 'vitest';
import { dartName, relativeTime } from '../src/lib/format';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/lib/settings';
import { socketUrl } from '../src/lib/socket';
import { momentOf } from '../src/lib/moments';
import { formatAverage, playerStats, recentTurnScores } from '../src/lib/stats';

function match(
  players: string[],
  config = {},
  turns: Array<{ ring: 'S' | 'T' | 'D'; sector: number }[]> = [],
) {
  const events: GameEvent[] = [
    {
      seq: 1,
      type: 'MatchCreated',
      config: x01ConfigSchema.parse(config),
      players: players.map((id) => ({ id, name: id })),
    },
  ];
  let seq = 1;
  for (const turn of turns) {
    for (const d of turn) {
      events.push({ seq: ++seq, type: 'DartThrown', segment: d, source: 'simulator' });
    }
    events.push({ seq: ++seq, type: 'BoardCleared' });
  }
  return reduce(events);
}

describe('playerStats', () => {
  it('ist leer vor dem ersten Dart', () => {
    const stats = playerStats(match(['a', 'b']));
    expect(stats.a).toMatchObject({ average: null, lastTurn: null, legsWon: 0, rank: null });
  });

  it('berechnet 3-Dart-Average und letzte Aufnahme pro Spieler', () => {
    const t20 = { ring: 'T', sector: 20 } as const;
    const s1 = { ring: 'S', sector: 1 } as const;
    const stats = playerStats(
      match(['a', 'b'], {}, [
        [t20, t20, t20],
        [s1, s1, s1],
        [t20, s1, s1],
      ]),
    );
    expect(stats.a?.average).toBe(((180 + 62) / 6) * 3);
    expect(stats.a?.lastTurn).toBe(62);
    expect(stats.b?.average).toBe(3);
    expect(stats.b?.lastTurn).toBe(3);
  });

  it('Bust zählt als 0 Punkte', () => {
    const t20 = { ring: 'T', sector: 20 } as const;
    const stats = playerStats(match(['a'], { startScore: 32 }, [[t20]]));
    expect(stats.a?.average).toBe(0);
    expect(stats.a?.lastTurn).toBe(0);
  });

  it('die laufende Aufnahme zählt zum Average, aber noch nicht als letzte Aufnahme', () => {
    const t20 = { ring: 'T', sector: 20 } as const;
    const state = match(['a'], {}, [[t20]]);
    const open = reduce([
      ...[1].map(
        () =>
          ({
            seq: 1,
            type: 'MatchCreated',
            config: x01ConfigSchema.parse({}),
            players: [{ id: 'a', name: 'a' }],
          }) as GameEvent,
      ),
      { seq: 2, type: 'DartThrown', segment: t20, source: 'simulator' },
    ]);
    expect(state.turns[0]?.endReason).toBe('takeout');
    expect(playerStats(open).a).toMatchObject({ average: 180, lastTurn: null });
  });

  it('zeigt Legs, Sets und Platzierung', () => {
    const d20 = { ring: 'D', sector: 20 } as const;
    const state = match(['a', 'b'], { startScore: 40, legsToWin: 2 }, [[d20]]);
    const stats = playerStats(state);
    expect(stats.a).toMatchObject({ legsWon: 1, setsWon: 0 });
  });
});

describe('Format', () => {
  it('Average im deutschen Format', () => {
    expect(formatAverage(54.333)).toBe('54,3');
    expect(formatAverage(null)).toBe('–');
  });

  it('Dart-Namen', () => {
    expect(dartName({ sector: 20, ring: 'T' })).toBe('Triple 20');
    expect(dartName({ sector: 8, ring: 'D' })).toBe('Double 8');
    expect(dartName({ sector: 5, ring: 'S' })).toBe('Single 5');
    expect(dartName({ sector: 25, ring: 'SB' })).toBe('25');
    expect(dartName({ sector: 25, ring: 'DB' })).toBe('Bull');
    expect(dartName({ sector: 0, ring: 'MISS' })).toBe('Daneben');
  });

  it('relative Zeit', () => {
    const now = new Date('2026-12-04T10:00:00Z');
    expect(relativeTime(null, now)).toBe('noch keine Nachricht');
    expect(relativeTime('2026-12-04T09:59:58Z', now)).toBe('gerade eben');
    expect(relativeTime('2026-12-04T09:59:30Z', now)).toBe('vor 30 s');
    expect(relativeTime('2026-12-04T09:57:00Z', now)).toBe('vor 3 min');
    expect(relativeTime('2026-12-04T07:00:00Z', now)).toBe('vor 3 h');
  });
});

describe('Einstellungen', () => {
  it('fehlende Schlüssel bekommen den Standard, unbekannte werden ignoriert', () => {
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ foo: 1 })).toEqual(DEFAULT_SETTINGS);
    const merged = mergeSettings({
      markColor: '#ff0000',
      theme: 'light',
      scale: 1.5,
      lastLineup: ['a', 3, 'b'],
    });
    expect(merged).toMatchObject({
      markColor: '#ff0000',
      theme: 'light',
      scale: 1.5,
      lastLineup: ['a', 'b'],
    });
  });

  it('verwirft ungültige Werte einzeln', () => {
    const merged = mergeSettings({
      markColor: 'rot',
      scale: 9,
      lastConfig: { startScore: 1 },
      simulatorOpen: 'ja',
    });
    expect(merged.markColor).toBe(DEFAULT_SETTINGS.markColor);
    expect(merged.scale).toBe(1);
    expect(merged.lastConfig).toEqual(DEFAULT_SETTINGS.lastConfig);
    expect(merged.simulatorOpen).toBe(true);
  });

  it('übernimmt gültige gespeicherte Spiel-Einstellungen', () => {
    expect(
      mergeSettings({ lastConfig: { startScore: 301, outRule: 'single' } }).lastConfig,
    ).toMatchObject({
      startScore: 301,
      outRule: 'single',
    });
  });
});

describe('socketUrl', () => {
  it('wählt ws oder wss passend zum Protokoll', () => {
    expect(socketUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/ws');
    expect(socketUrl({ protocol: 'https:', host: 'darts.local' })).toBe('wss://darts.local/ws');
  });
});

describe('Ton-Einstellungen', () => {
  it('nimmt gültige Werte und ersetzt ungültige durch den Standard', () => {
    const merged = mergeSettings({ soundMuted: true, effectsVolume: 0.3, soundPack: 'Retro' });
    expect(merged).toMatchObject({ soundMuted: true, effectsVolume: 0.3, soundPack: 'Retro' });
    const broken = mergeSettings({ soundMuted: 'ja', effectsVolume: 7, soundPack: '' });
    expect(broken.soundMuted).toBe(false);
    expect(broken.effectsVolume).toBe(DEFAULT_SETTINGS.effectsVolume);
    expect(broken.soundPack).toBe('standard');
  });
});

describe('momentOf', () => {
  const t20 = { ring: 'T' as const, sector: 20 };

  it('erkennt 180 nach drei Triple 20', () => {
    const state = match(['a', 'b'], {}, [[t20, t20, t20]]);
    expect(momentOf(state.turns[0] as TurnRecord)?.text).toBe('180');
  });

  it('zeigt nichts bei weniger als 180', () => {
    const state = match(['a', 'b'], {}, [[t20, t20, { ring: 'S', sector: 20 }]]);
    expect(momentOf(state.turns[0] as TurnRecord)).toBeNull();
  });

  it('erkennt ein hohes Finish ab 100', () => {
    const state = match(['a', 'b'], { startScore: 100 }, [[t20, { ring: 'D', sector: 20 }]]);
    const turn = state.turns[0] as TurnRecord;
    expect(turn.endReason).toBe('checkout');
    expect(momentOf(turn)?.text).toBe('Highfinish 100');
  });
});

describe('recentTurnScores', () => {
  const t20 = { ring: 'T' as const, sector: 20 };
  const s1 = { ring: 'S' as const, sector: 1 };

  it('liefert die Aufnahmen eines Spielers, die älteste zuerst', () => {
    const state = match(['a', 'b'], {}, [
      [t20, t20, t20],
      [s1, s1, s1],
      [t20, s1, s1],
      [s1, s1, s1],
    ]);
    expect(recentTurnScores(state, 'a')).toEqual([180, 62]);
    expect(recentTurnScores(state, 'b')).toEqual([3, 3]);
  });

  it('kürzt auf die letzten Aufnahmen', () => {
    const turns = Array.from({ length: 12 }, () => [s1, s1, s1]);
    const state = match(['a'], {}, turns);
    expect(recentTurnScores(state, 'a', 8)).toHaveLength(8);
  });

  it('zählt eine laufende Aufnahme nicht mit', () => {
    const state = match(['a', 'b'], {}, []);
    expect(recentTurnScores(state, 'a')).toEqual([]);
  });
});
