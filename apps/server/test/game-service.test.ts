import { describe, expect, it, vi } from 'vitest';
import { CommandError } from '../src/game-service';
import type { Harness } from './helpers';
import { makeHarness, seg } from './helpers';

async function started(names?: string[], config: Record<string, unknown> = {}): Promise<Harness> {
  const h = await makeHarness(names);
  h.run({
    type: 'createMatch',
    playerIds: h.playerIds,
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
      ...config,
    } as never,
  });
  return h;
}

const state = (h: Harness) => h.service.snapshot().match!.state;

describe('GameService – Spielstart', () => {
  it('ohne Spiel gibt es keinen Match-Ausschnitt', async () => {
    const h = await makeHarness();
    expect(h.service.snapshot().match).toBeNull();
    expect(h.service.snapshot().simulator).toBe(true);
  });

  it('startet ein Spiel mit den gewählten Spielern in der gewählten Reihenfolge', async () => {
    const h = await makeHarness(['Anna', 'Bert', 'Cora']);
    const [a, b, c] = h.playerIds as [string, string, string];
    h.run({ type: 'createMatch', playerIds: [c, a, b], config: { startScore: 301 } as never });
    const snap = h.service.snapshot();
    expect(snap.match?.state.players.map((p) => p.name)).toEqual(['Cora', 'Anna', 'Bert']);
    expect(snap.match?.state.config.startScore).toBe(301);
    expect(snap.match?.state.activePlayerId).toBe(c);
    expect(snap.match?.eventCount).toBe(1);
  });

  it('verweigert den Start ohne Verbindung', async () => {
    const h = await makeHarness();
    await h.simulator.stop();
    expect(() =>
      h.run({ type: 'createMatch', playerIds: h.playerIds, config: {} as never }),
    ).toThrow(expect.objectContaining({ code: 'not-ready' }));
    expect(h.service.snapshot().connection.canStart).toBe(false);
  });

  it('verweigert unbekannte, doppelte und archivierte Spieler', async () => {
    const h = await makeHarness();
    const [a] = h.playerIds as [string];
    expect(() => h.run({ type: 'createMatch', playerIds: ['nope'], config: {} as never })).toThrow(
      expect.objectContaining({ code: 'unknown-player' }),
    );
    expect(() => h.run({ type: 'createMatch', playerIds: [a, a], config: {} as never })).toThrow(
      expect.objectContaining({ code: 'duplicate-player' }),
    );
    h.players.setArchived(a, true);
    expect(() => h.run({ type: 'createMatch', playerIds: [a], config: {} as never })).toThrow(
      expect.objectContaining({ code: 'archived-player' }),
    );
  });

  it('ein neues Spiel schließt ein laufendes ab', async () => {
    const h = await started();
    const firstId = h.service.snapshot().match!.id;
    h.run({ type: 'createMatch', playerIds: h.playerIds, config: {} as never });
    const events = h.store.list(firstId);
    expect(events.at(-1)?.type).toBe('MatchAborted');
    expect(h.service.snapshot().match!.id).not.toBe(firstId);
  });

  it('würfelt bei zufälliger Startreihenfolge einen Seed aus', async () => {
    const h = await started(undefined, { startOrder: 'random', seed: 0 });
    expect(state(h).config.seed).toBeGreaterThan(0);
  });
});

describe('GameService – Würfe aus der Wurfquelle', () => {
  it('ein Simulator-Dart landet im Spiel und löst eine Änderung aus', async () => {
    const h = await started();
    const changed = vi.fn();
    h.service.on('change', changed);
    h.run({ type: 'simThrow', segment: seg('T20') });
    const s = state(h);
    expect(s.legPlayers[h.playerIds[0]!]?.remaining).toBe(441);
    expect(s.turns[0]?.darts[0]).toMatchObject({ source: 'simulator' });
    expect(s.turns[0]?.darts[0]?.coords).toBeDefined();
    expect(changed).toHaveBeenCalled();
  });

  it('Takeout wechselt den Spieler', async () => {
    const h = await started();
    h.run({ type: 'simThrow', segment: seg('S1') });
    h.run({ type: 'simTakeout' });
    expect(state(h).activePlayerId).toBe(h.playerIds[1]);
  });

  it('Würfe ohne laufendes Spiel werden verworfen', async () => {
    const h = await makeHarness();
    h.run({ type: 'simThrow', segment: seg('T20') });
    h.run({ type: 'simTakeout' });
    expect(h.service.snapshot().match).toBeNull();
  });

  it('nach Spielende werden Würfe nicht mehr protokolliert', async () => {
    const h = await started(['Anna'], { startScore: 40 });
    h.run({ type: 'simThrow', segment: seg('D20') });
    expect(state(h).phase).toBe('finished');
    const count = h.service.snapshot().match!.eventCount;
    h.run({ type: 'simThrow', segment: seg('S1') });
    h.run({ type: 'simTakeout' });
    expect(h.service.snapshot().match!.eventCount).toBe(count);
  });

  it('simThrowAt wirft an Koordinaten', async () => {
    const h = await started();
    h.run({ type: 'simThrowAt', x: 0, y: 103 });
    expect(state(h).turns[0]?.darts[0]?.segment).toEqual(seg('T20'));
  });

  it('simRandom zielt auf das vorgeschlagene Finish', async () => {
    const h = await started(['Anna'], { startScore: 40 });
    h.run({ type: 'simRandom', sigma: 0 });
    expect(state(h).phase).toBe('finished'); // aimed at D20 without scatter
  });

  it('simRandom zielt sonst auf die Triple 20', async () => {
    const h = await started();
    h.run({ type: 'simRandom', sigma: 0 });
    expect(state(h).turns[0]?.darts[0]?.segment).toEqual(seg('T20'));
  });

  it('simRandom wirft mit Standard-Streuung', async () => {
    const h = await started();
    h.run({ type: 'simRandom' });
    expect(state(h).turns[0]?.darts).toHaveLength(1);
  });
});

describe('GameService – Korrekturen und Undo', () => {
  it('Undo nimmt den letzten Dart zurück, auch über den Spielerwechsel', async () => {
    const h = await started();
    h.run({ type: 'simThrow', segment: seg('T20') });
    h.run({ type: 'simTakeout' });
    expect(h.service.snapshot().match?.undoTarget).toBe(3);
    h.run({ type: 'undo' });
    expect(state(h).activePlayerId).toBe(h.playerIds[0]);
    h.run({ type: 'undo' });
    expect(state(h).legPlayers[h.playerIds[0]!]?.remaining).toBe(501);
    expect(h.service.snapshot().match?.undoTarget).toBeNull();
    expect(() => h.run({ type: 'undo' })).toThrow(
      expect.objectContaining({ code: 'nothing-to-undo' }),
    );
  });

  it('korrigiert, entfernt und fügt Darts hinzu', async () => {
    const h = await started();
    h.run({ type: 'simThrow', segment: seg('T20') });
    const dartId = state(h).turns[0]!.darts[0]!.id;
    h.run({ type: 'correctDart', dartId, segment: seg('S20') });
    expect(state(h).legPlayers[h.playerIds[0]!]?.remaining).toBe(481);
    h.run({ type: 'addDart', segment: seg('S1'), afterSeq: null });
    expect(state(h).turns[0]?.darts).toHaveLength(2);
    h.run({ type: 'addDart', segment: seg('MISS'), afterSeq: dartId });
    expect(state(h).turns[0]?.darts.map((d) => d.segment.ring)).toEqual(['S', 'MISS', 'S']);
    h.run({ type: 'removeDart', dartId });
    expect(state(h).turns[0]?.darts).toHaveLength(2);
  });

  it('kennt auch überzählige Darts als Ziel', async () => {
    const h = await started();
    for (const l of ['S1', 'S1', 'S1', 'S5']) h.run({ type: 'simThrow', segment: seg(l) });
    const extra = state(h).turns[0]!.extraDarts[0]!.id;
    h.run({ type: 'removeDart', dartId: extra });
    expect(state(h).turns[0]?.extraDarts).toHaveLength(0);
  });

  it('weist unbekannte Ziele ab', async () => {
    const h = await started();
    expect(() => h.run({ type: 'correctDart', dartId: 99, segment: seg('S1') })).toThrow(
      expect.objectContaining({ code: 'unknown-target' }),
    );
    expect(() => h.run({ type: 'removeDart', dartId: 99 })).toThrow(
      expect.objectContaining({ code: 'unknown-target' }),
    );
    expect(() => h.run({ type: 'addDart', segment: seg('S1'), afterSeq: 99 })).toThrow(
      expect.objectContaining({ code: 'unknown-target' }),
    );
    // MatchCreated (seq 1) is not a valid insert anchor.
    expect(() => h.run({ type: 'addDart', segment: seg('S1'), afterSeq: 1 })).toThrow(
      expect.objectContaining({ code: 'unknown-target' }),
    );
  });

  it('Nächster Spieler und Abbrechen', async () => {
    const h = await started();
    h.run({ type: 'nextPlayer' });
    expect(state(h).activePlayerId).toBe(h.playerIds[1]);
    h.run({ type: 'abortMatch' });
    expect(state(h).phase).toBe('aborted');
    expect(() => h.run({ type: 'nextPlayer' })).toThrow(
      expect.objectContaining({ code: 'match-over' }),
    );
    expect(() => h.run({ type: 'abortMatch' })).toThrow(CommandError);
  });

  it('Befehle ohne Spiel werden abgewiesen', async () => {
    const h = await makeHarness();
    for (const type of ['undo', 'nextPlayer', 'abortMatch', 'simRandom'] as const) {
      expect(() => h.run({ type })).toThrow(expect.objectContaining({ code: 'no-match' }));
    }
  });

  it('Simulator-Befehle brauchen den Simulator', async () => {
    const h = await started();
    const { GameService } = await import('../src/game-service');
    const noSim = new GameService({
      store: h.store,
      players: h.players,
      sources: [h.simulator],
      monitor: h.monitor,
    });
    expect(() => noSim.execute({ type: 'simTakeout' })).toThrow(
      expect.objectContaining({ code: 'no-simulator' }),
    );
    expect(noSim.snapshot().simulator).toBe(false);
  });
});

describe('GameService – Verbindung und Snapshot', () => {
  it('der Simulator kann Verbindungsabbruch und Rückkehr nachstellen', async () => {
    const h = await started();
    h.run({ type: 'simConnection', connected: false });
    expect(h.service.snapshot().connection.level).toBe('red');
    h.run({ type: 'simThrow', segment: seg('S1') }); // ignored while disconnected
    expect(state(h).turns[0]?.darts).toHaveLength(0);
    h.run({ type: 'simConnection', connected: true });
    expect(h.service.snapshot().connection.level).toBe('green');
  });

  it('Snapshot enthält Spieler, Verbindung und eine steigende Version', async () => {
    const h = await started();
    const before = h.service.snapshot();
    expect(before.players).toHaveLength(3);
    expect(before.connection.level).toBe('green');
    h.run({ type: 'simThrow', segment: seg('S1') });
    expect(h.service.snapshot().version).toBeGreaterThan(before.version);
  });

  it('meldet Verbindungsänderungen als Änderung', async () => {
    const h = await started();
    const changed = vi.fn();
    h.service.on('change', changed);
    await h.simulator.stop();
    expect(changed).toHaveBeenCalled();
    expect(h.service.snapshot().connection.level).toBe('red');
  });

  it('die Checkout-Leiste folgt dem aktiven Spieler', async () => {
    const h = await started(['Anna'], { startScore: 170 });
    const slots = h.service.snapshot().match!.checkout.slots;
    expect(slots.map((s) => s.kind)).toEqual(['suggested', 'suggested', 'suggested']);
  });
});
