import { describe, expect, it } from 'vitest';
import { reduce, undoTarget } from '../src';
import type { GameEvent } from '../src';
import { Match, labels } from './helpers';

describe('Korrekturen', () => {
  it('ändert einen Dart und rechnet alle Folgeaufnahmen neu', () => {
    const m = new Match(2);
    const [first] = m.turn('T20', 'T20', 'T20'); // p1: 321
    m.turn('S1', 'S1', 'S1'); // p2: 498
    m.turn('T20', 'T20', 'T20'); // p1: 141
    expect(m.state.legPlayers.p1?.remaining).toBe(141);

    m.correct(first as number, 'S20'); // 160 less → p1 +40
    const s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(181);
    expect(s.legPlayers.p2?.remaining).toBe(498);
    expect(s.turns[0]?.darts[0]).toMatchObject({
      corrected: true,
      source: 'manual',
      originalSegment: { sector: 20, ring: 'T' },
      originalSource: 'simulator',
      remainingAfter: 481,
    });
    expect(s.turns[0]?.scored).toBe(140);
    expect(s.turns[2]?.darts[0]).toMatchObject({ remainingBefore: 361 });
  });

  it('mehrfache Korrektur desselben Darts behält das Original', () => {
    const m = new Match(1);
    const [id] = m.darts('T20');
    m.correct(id as number, 'S20');
    m.correct(id as number, 'D10');
    const dart = m.lastTurn.darts[0];
    expect(dart?.segment).toEqual({ sector: 10, ring: 'D' });
    expect(dart?.originalSegment).toEqual({ sector: 20, ring: 'T' });
  });

  it('eine Korrektur kann einen Bust erzeugen und die Folgen neu berechnen', () => {
    const m = new Match(2, { startScore: 100 });
    const ids = m.turn('S20', 'S20', 'S20'); // p1: 40 left
    m.turn('S1'); // p2: 99
    m.dart('D20'); // p1 checks out → match over
    expect(m.state.phase).toBe('finished');

    m.correct(ids[0] as number, 'T20'); // 60 + 20 + 20 = 100 → 0 with a single: bust
    const s = m.state;
    expect(s.turns[0]).toMatchObject({ endReason: 'bust', scored: 0, endRemaining: 100 });
    expect(s.turns[0]?.darts[2]).toMatchObject({ bust: true });
    expect(s.phase).toBe('throwing'); // p1 is now in the middle of their second turn
    expect(s.matchResult).toBeNull();
    expect(s.legPlayers.p1?.remaining).toBe(60); // 100 - D20
    expect(s.activePlayerId).toBe('p1');
  });

  it('eine Korrektur kann einen Bust beseitigen und ein Checkout entsteht', () => {
    const m = new Match(2, { startScore: 100 });
    const ids = m.darts('T20', 'S20', 'S20'); // 40, 20, then 0 with a single → bust
    expect(m.lastTurn.endReason).toBe('bust');
    m.clear();
    m.turn('S1'); // p2
    m.correct(ids[2] as number, 'D10'); // 100 - 60 - 20 - 20 = 0 with a double
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchResult?.winnerId).toBe('p1');
    // The later p2 turn no longer counts.
    expect(s.warnings.map((w) => w.code)).toEqual(['event-after-end']);
    expect(s.legPlayers.p2?.remaining).toBe(100);
  });

  it('Korrektur in einer früheren Aufnahme ändert, wer als Nächstes dran ist, nicht', () => {
    const m = new Match(3);
    const [id] = m.turn('S1');
    m.turn('S1');
    m.correct(id as number, 'MISS');
    expect(m.state.activePlayerId).toBe('p3');
  });

  it('Korrektur eines Extra-Darts bleibt ein Extra-Dart', () => {
    const m = new Match(1);
    m.darts('S1', 'S1', 'S1');
    const extra = m.dart('T20');
    m.correct(extra, 'S5');
    expect(m.lastTurn.extraDarts[0]?.segment).toEqual({ sector: 5, ring: 'S' });
    expect(m.state.legPlayers.p1?.remaining).toBe(498);
  });

  it('entfernt Phantom-Darts', () => {
    const m = new Match(2);
    const ids = m.darts('T20', 'S5', 'T20');
    m.clear();
    expect(m.state.turns[0]?.endReason).toBe('three-darts');
    m.remove(ids[1] as number);
    const s = m.state;
    expect(labels(s.turns[0] as never)).toEqual(['T20', 'T20']);
    expect(s.turns[0]?.endReason).toBe('takeout');
    expect(s.legPlayers.p1?.remaining).toBe(381);
    expect(s.activePlayerId).toBe('p2');
  });

  it('fügt einen nicht erkannten Dart am Ende der Aufnahme hinzu', () => {
    const m = new Match(2);
    m.darts('T20', 'T20');
    m.insert('S5', null);
    expect(m.lastTurn.endReason).toBe('three-darts');
    expect(m.state.legPlayers.p1?.remaining).toBe(376);
    expect(m.lastTurn.darts[2]).toMatchObject({ source: 'manual' });
  });

  it('fügt einen Dart mitten in eine frühere Aufnahme ein', () => {
    const m = new Match(2);
    const ids = m.turn('T20', 'T20');
    m.turn('S1');
    m.insert('S1', ids[0] as number);
    const s = m.state;
    expect(labels(s.turns[0] as never)).toEqual(['T20', 'S1', 'T20']);
    expect(s.turns[0]?.endReason).toBe('three-darts');
    expect(s.legPlayers.p1?.remaining).toBe(380);
  });

  it('ein eingefügter Dart direkt nach dem Takeout gehört in die nächste Aufnahme', () => {
    const m = new Match(2);
    m.dart('S1');
    const clearSeq = m.clear();
    m.insert('S20', clearSeq);
    const s = m.state;
    expect(s.turns[1]?.playerId).toBe('p2');
    expect(s.turns[1]?.darts).toHaveLength(1);
    expect(s.legPlayers.p2?.remaining).toBe(481);
  });

  it('zu viele Darts: der vierte wird durch Löschen des ersten zum gültigen Dart', () => {
    const m = new Match(1);
    const ids = m.darts('S1', 'S2', 'S3', 'S4');
    expect(m.lastTurn.extraDarts).toHaveLength(1);
    m.remove(ids[0] as number);
    expect(m.lastTurn.extraDarts).toHaveLength(0);
    expect(m.lastTurn.darts).toHaveLength(3);
    expect(m.state.legPlayers.p1?.remaining).toBe(501 - 9);
  });

  it('meldet unbekannte Ziele, ohne abzustürzen', () => {
    const m = new Match(1);
    m.dart('S1');
    const a = m.correct(999, 'S2');
    const b = m.remove(999);
    const c = m.insert('S3', 999);
    const s = m.state;
    expect(s.warnings.map((w) => [w.seq, w.code])).toEqual([
      [a, 'unknown-target'],
      [b, 'unknown-target'],
      [c, 'unknown-target'],
    ]);
    expect(s.legPlayers.p1?.remaining).toBe(500);
  });

  it('ein entfernter Dart kann nicht mehr korrigiert werden', () => {
    const m = new Match(1);
    const [id] = m.darts('S1');
    m.remove(id as number);
    const w = m.correct(id as number, 'S2');
    expect(m.state.warnings).toEqual([expect.objectContaining({ seq: w, code: 'unknown-target' })]);
  });
});

describe('Undo', () => {
  it('macht den letzten Dart rückgängig', () => {
    const m = new Match(1);
    m.dart('T20');
    expect(m.state.legPlayers.p1?.remaining).toBe(441);
    m.undoLast();
    expect(m.state.legPlayers.p1?.remaining).toBe(501);
    expect(m.state.turns[0]?.darts).toHaveLength(0);
  });

  it('macht über den Spielerwechsel hinweg rückgängig', () => {
    const m = new Match(2);
    m.turn('T20', 'T20', 'T20');
    m.dart('S1');
    expect(m.state.activePlayerId).toBe('p2');
    m.undoLast(); // the S1
    expect(m.state.activePlayerId).toBe('p2');
    expect(m.state.turns[1]?.darts).toHaveLength(0);
    m.undoLast(); // the takeout: back to p1
    const s = m.state;
    expect(s.activePlayerId).toBe('p1');
    expect(s.phase).toBe('awaiting-takeout');
    expect(s.turns).toHaveLength(1);
    expect(s.legPlayers.p1?.remaining).toBe(321);
    m.undoLast(); // third T20 → p1 is throwing again
    expect(m.state.phase).toBe('throwing');
    expect(m.state.legPlayers.p1?.remaining).toBe(381);
  });

  it('mehrstufig bis zum Anfang', () => {
    const m = new Match(3);
    m.turn('T20', 'S5');
    m.turn('D20');
    m.turn('S1', 'S1', 'S1');
    const fresh = new Match(3).state;
    let guard = 0;
    while (undoTarget(m.events) !== null && guard++ < 100) m.undoLast();
    const s = m.state;
    expect(s.activePlayerId).toBe('p1');
    expect(s.legPlayers).toEqual(fresh.legPlayers);
    expect(s.turns).toEqual(fresh.turns);
  });

  it('nimmt einen Checkout zurück', () => {
    const m = new Match(2, { startScore: 40 });
    m.dart('D20');
    expect(m.state.phase).toBe('finished');
    m.undoLast();
    const s = m.state;
    expect(s.phase).toBe('throwing');
    expect(s.matchResult).toBeNull();
    expect(s.matchWinnerId).toBeNull();
    expect(s.legPlayers.p1).toMatchObject({ remaining: 40, finishedRank: null });
  });

  it('nimmt eine Korrektur zurück', () => {
    const m = new Match(1);
    const [id] = m.darts('T20');
    const corr = m.correct(id as number, 'S1');
    expect(m.state.legPlayers.p1?.remaining).toBe(500);
    m.undo(corr);
    expect(m.state.legPlayers.p1?.remaining).toBe(441);
    expect(m.state.turns[0]?.darts[0]?.corrected).toBe(false);
  });

  it('kann auch ältere Ereignisse gezielt zurücknehmen', () => {
    const m = new Match(1);
    const [a] = m.darts('T20', 'T20');
    m.undo(a as number);
    const s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(441);
    expect(s.turns[0]?.darts).toHaveLength(1);
  });

  it('lehnt ungültige Ziele mit Warnung ab', () => {
    const m = new Match(1);
    const d = m.dart('S1');
    const u1 = m.undo(1); // MatchCreated
    const u2 = m.undo(999); // unknown
    const u3 = m.undo(d);
    const u4 = m.undo(u3); // an Undo
    const u5 = m.undo(d); // already undone
    const s = m.state;
    expect(s.warnings.map((w) => [w.seq, w.code])).toEqual([
      [u1, 'invalid-undo'],
      [u2, 'invalid-undo'],
      [u4, 'invalid-undo'],
      [u5, 'invalid-undo'],
    ]);
    expect(s.legPlayers.p1?.remaining).toBe(501);
  });

  it('undoTarget liefert null, wenn nichts zurückzunehmen ist', () => {
    const m = new Match(1);
    expect(undoTarget(m.events)).toBeNull();
    const d = m.dart('S1');
    expect(undoTarget(m.events)).toBe(d);
    m.undo(d);
    expect(undoTarget(m.events)).toBeNull();
  });
});

describe('Event-Log', () => {
  it('muss mit MatchCreated beginnen', () => {
    const m = new Match(1);
    m.dart('S1');
    expect(() => reduce(m.events.slice(1))).toThrow(/MatchCreated/);
    expect(() => reduce([])).toThrow(/MatchCreated/);
  });

  it('muss aufsteigende seq haben', () => {
    const m = new Match(1);
    m.dart('S1');
    const events = [m.events[0], { ...(m.events[1] as GameEvent), seq: 1 }] as GameEvent[];
    expect(() => reduce(events)).toThrow(/aufsteigend/);
  });

  it('lehnt doppelte Spieler-IDs und leere Spielerlisten ab', () => {
    const base = new Match(1).events[0] as Extract<GameEvent, { type: 'MatchCreated' }>;
    const dup = { ...base, players: [base.players[0], base.players[0]] } as GameEvent;
    expect(() => reduce([dup])).toThrow(/doppelte/);
    const none = { ...base, players: [] } as GameEvent;
    expect(() => reduce([none])).toThrow(/ohne Spieler/);
  });

  it('lehnt eine ungültige Konfiguration ab', () => {
    const base = new Match(1).events[0] as Extract<GameEvent, { type: 'MatchCreated' }>;
    const bad = { ...base, config: { ...base.config, startScore: 1 } } as GameEvent;
    expect(() => reduce([bad])).toThrow();
  });

  it('ein zweites MatchCreated wird ignoriert', () => {
    const m = new Match(1);
    const again = m.add({
      type: 'MatchCreated',
      config: (m.events[0] as Extract<GameEvent, { type: 'MatchCreated' }>).config,
      players: [{ id: 'x', name: 'X' }],
    });
    const s = m.state;
    expect(s.players).toHaveLength(1);
    expect(s.warnings).toEqual([
      expect.objectContaining({ seq: again, code: 'duplicate-match-created' }),
    ]);
  });

  it('ist deterministisch', () => {
    const m = new Match(4, { startOrder: 'random', seed: 7, legsToWin: 3 });
    m.turn('T20', 'T20', 'T20');
    m.turn('S1');
    expect(reduce(m.events)).toEqual(reduce(m.events));
  });
});
