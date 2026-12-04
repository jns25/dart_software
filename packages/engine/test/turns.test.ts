import { describe, expect, it } from 'vitest';
import { Match, labels } from './helpers';

describe('Aufnahme und Spielerwechsel', () => {
  it('startet mit dem ersten Spieler und vollen Punkten', () => {
    const s = new Match(3).state;
    expect(s.phase).toBe('throwing');
    expect(s.activePlayerId).toBe('p1');
    expect(s.legNo).toBe(1);
    expect(s.setNo).toBe(1);
    expect(s.legOrder).toEqual(['p1', 'p2', 'p3']);
    expect(s.legPlayers.p1).toMatchObject({ remaining: 501, opened: true, finishedRank: null });
    expect(s.turns).toHaveLength(1);
    expect(s.derived).toEqual([
      { type: 'LegStarted', atSeq: 1, legNo: 1, setNo: 1, starterId: 'p1' },
    ]);
  });

  it('zählt Punkte und beendet die Aufnahme nach drei Darts, wechselt aber erst beim Takeout', () => {
    const m = new Match(2);
    m.darts('T20', 'T20', 'T20');
    let s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(321);
    expect(s.phase).toBe('awaiting-takeout');
    expect(s.activePlayerId).toBe('p1');
    expect(m.lastTurn).toMatchObject({ endReason: 'three-darts', scored: 180, closed: false });
    m.clear();
    s = m.state;
    expect(s.phase).toBe('throwing');
    expect(s.activePlayerId).toBe('p2');
    expect(s.turns[0]).toMatchObject({ closed: true, endReason: 'three-darts' });
    expect(s.legPlayers.p1?.turnsTaken).toBe(1);
  });

  it('Dart-Nummern und Zwischenstände werden pro Dart protokolliert', () => {
    const m = new Match(1);
    m.darts('T20', 'S5', 'D10');
    const darts = m.lastTurn.darts;
    expect(darts.map((d) => d.dartNo)).toEqual([1, 2, 3]);
    expect(darts.map((d) => d.remainingBefore)).toEqual([501, 441, 436]);
    expect(darts.map((d) => d.remainingAfter)).toEqual([441, 436, 416]);
    expect(darts.map((d) => d.scored)).toEqual([60, 5, 20]);
    expect(labels(m.lastTurn)).toEqual(['T20', 'S5', 'D10']);
  });

  it('hält einen vierten Dart als Extra zurück und warnt', () => {
    const m = new Match(2);
    m.darts('S1', 'S1', 'S1');
    const extraId = m.dart('T20');
    const s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(498);
    expect(m.lastTurn.extraDarts).toHaveLength(1);
    expect(m.lastTurn.extraDarts[0]).toMatchObject({
      id: extraId,
      counted: false,
      dartNo: 4,
      scored: 0,
    });
    expect(s.warnings).toEqual([expect.objectContaining({ seq: extraId, code: 'extra-dart' })]);
    m.clear();
    expect(m.state.activePlayerId).toBe('p2');
    expect(m.state.legPlayers.p1?.remaining).toBe(498);
  });

  it('wechselt bei Board geleert auch nach weniger als drei Darts', () => {
    const m = new Match(2);
    m.dart('T20');
    m.clear();
    const s = m.state;
    expect(s.activePlayerId).toBe('p2');
    expect(s.turns[0]).toMatchObject({ endReason: 'takeout', closed: true });
    expect(s.derived).toContainEqual(
      expect.objectContaining({ type: 'TurnEnded', playerId: 'p1', reason: 'takeout' }),
    );
  });

  it('ignoriert Board geleert ohne geworfenen Dart', () => {
    const m = new Match(2);
    m.clear();
    m.clear();
    const s = m.state;
    expect(s.activePlayerId).toBe('p1');
    expect(s.turns).toHaveLength(1);
  });

  it('Nächster Spieler überspringt auch ohne Darts', () => {
    const m = new Match(3);
    m.next();
    const s = m.state;
    expect(s.activePlayerId).toBe('p2');
    expect(s.turns[0]).toMatchObject({ endReason: 'manual', closed: true });
    m.next('timeout');
    expect(m.state.turns[1]?.endReason).toBe('timeout');
    expect(m.state.activePlayerId).toBe('p3');
  });

  it('Nächster Spieler nach drei Darts behält den Grund aus den Regeln', () => {
    const m = new Match(2);
    m.darts('S1', 'S1', 'S1');
    m.next();
    expect(m.state.turns[0]?.endReason).toBe('three-darts');
    expect(m.state.activePlayerId).toBe('p2');
  });

  it('läuft reihum und zählt die Runden pro Spieler', () => {
    const m = new Match(3);
    for (let i = 0; i < 6; i++) m.turn('S1');
    const s = m.state;
    expect(s.activePlayerId).toBe('p1');
    expect(s.turns.map((t) => [t.playerId, t.roundNo])).toEqual([
      ['p1', 1],
      ['p2', 1],
      ['p3', 1],
      ['p1', 2],
      ['p2', 2],
      ['p3', 2],
      ['p1', 3],
    ]);
    expect(s.legPlayers.p1?.remaining).toBe(499);
  });

  it('ein Spieler spielt allein weiter', () => {
    const m = new Match(1);
    m.turn('S20');
    m.turn('S20');
    expect(m.state.turns).toHaveLength(3);
    expect(m.state.legPlayers.p1?.remaining).toBe(461);
  });

  it('merkt sich Quelle, Koordinaten und Zeit des Darts', () => {
    const m = new Match(1);
    m.add({
      type: 'DartThrown',
      segment: { sector: 20, ring: 'T' },
      source: 'autodarts',
      coords: { x: 0.1, y: -0.2 },
      receivedAt: '2026-12-04T10:00:00Z',
    });
    expect(m.lastTurn.darts[0]).toMatchObject({
      source: 'autodarts',
      coords: { x: 0.1, y: -0.2 },
      receivedAt: '2026-12-04T10:00:00Z',
      corrected: false,
    });
  });

  it('Miss zählt als Dart, bringt aber keine Punkte', () => {
    const m = new Match(1);
    m.darts('MISS', 'MISS', 'MISS');
    expect(m.state.legPlayers.p1?.remaining).toBe(501);
    expect(m.lastTurn.endReason).toBe('three-darts');
  });

  it('Handicap: eigene Startpunkte pro Spieler', () => {
    const m = new Match(
      [
        { id: 'a', name: 'Anna', startScore: 301 },
        { id: 'b', name: 'Bert' },
      ],
      { startScore: 501 },
    );
    const s = m.state;
    expect(s.legPlayers.a?.remaining).toBe(301);
    expect(s.legPlayers.b?.remaining).toBe(501);
  });
});

describe('Bust', () => {
  it('unter Null: Punkte der Aufnahme verfallen', () => {
    const m = new Match(2, { startScore: 32 });
    m.dart('S2');
    m.dart('T20');
    const s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(32);
    expect(m.lastTurn).toMatchObject({ endReason: 'bust', scored: 0, endRemaining: 32 });
    expect(m.lastTurn.darts[1]).toMatchObject({ bust: true, scored: 0, remainingAfter: 32 });
    expect(s.phase).toBe('awaiting-takeout');
    expect(s.derived.at(-1)).toMatchObject({ type: 'TurnEnded', reason: 'bust' });
  });

  it('Rest 1 unter Double Out', () => {
    const m = new Match(1, { startScore: 32 });
    m.darts('S20', 'S11'); // 12 left, then 1 left
    expect(m.state.legPlayers.p1?.remaining).toBe(32);
    expect(m.lastTurn.endReason).toBe('bust');
  });

  it('Rest 1 ist unter Single Out erlaubt', () => {
    const m = new Match(1, { startScore: 32, outRule: 'single' });
    m.darts('S20', 'S11');
    expect(m.state.legPlayers.p1?.remaining).toBe(1);
    expect(m.lastTurn.endReason).toBeNull();
  });

  it('Rest 0 ohne Double ist ein Bust', () => {
    const m = new Match(1, { startScore: 20 });
    m.dart('S20');
    expect(m.lastTurn.endReason).toBe('bust');
    expect(m.state.legPlayers.p1?.remaining).toBe(20);
  });

  it('Bull (25) ist kein gültiges Finish unter Double Out', () => {
    const m = new Match(1, { startScore: 25 });
    m.dart('25');
    expect(m.lastTurn.endReason).toBe('bust');
  });

  it('Master Out: Triple und Doppel gültig, Single nicht', () => {
    const triple = new Match(1, { startScore: 60, outRule: 'master' });
    triple.dart('T20');
    expect(triple.state.phase).toBe('finished');

    const dbl = new Match(1, { startScore: 40, outRule: 'master' });
    dbl.dart('D20');
    expect(dbl.state.phase).toBe('finished');

    const sgl = new Match(1, { startScore: 20, outRule: 'master' });
    sgl.dart('S20');
    expect(sgl.lastTurn.endReason).toBe('bust');
  });

  it('nach einem Bust sind weitere Darts der Aufnahme Extras', () => {
    const m = new Match(2, { startScore: 32 });
    m.darts('T20', 'S1');
    expect(m.lastTurn.darts).toHaveLength(1);
    expect(m.lastTurn.extraDarts).toHaveLength(1);
    expect(m.state.legPlayers.p1?.remaining).toBe(32);
  });

  it('der nächste Spieler wirft nach einem Bust mit seinem Stand weiter', () => {
    const m = new Match(2, { startScore: 32 });
    m.turn('T20');
    m.turn('S2');
    const s = m.state;
    expect(s.legPlayers.p1?.remaining).toBe(32);
    expect(s.legPlayers.p2?.remaining).toBe(30);
    expect(s.activePlayerId).toBe('p1');
  });
});

describe('Double In / Master In', () => {
  it('Double In: Punkte zählen erst ab dem Eröffnungsdoppel', () => {
    const m = new Match(1, { startScore: 100, inRule: 'double' });
    m.darts('S20', 'T20');
    expect(m.state.legPlayers.p1).toMatchObject({ remaining: 100, opened: false });
    expect(m.lastTurn.darts.map((d) => [d.scored, d.opening])).toEqual([
      [0, false],
      [0, false],
    ]);
    m.dart('D10');
    expect(m.state.legPlayers.p1).toMatchObject({ remaining: 80, opened: true });
    expect(m.lastTurn.darts[2]).toMatchObject({ opening: true, scored: 20 });
    expect(m.lastTurn.scored).toBe(20);
  });

  it('Double In: Bull öffnet, Single Bull nicht', () => {
    const a = new Match(1, { startScore: 100, inRule: 'double' });
    a.dart('25');
    expect(a.state.legPlayers.p1?.opened).toBe(false);
    a.dart('BULL');
    expect(a.state.legPlayers.p1).toMatchObject({ opened: true, remaining: 50 });
  });

  it('Master In: Triple öffnet', () => {
    const m = new Match(1, { startScore: 200, inRule: 'master' });
    m.dart('S20');
    expect(m.state.legPlayers.p1?.opened).toBe(false);
    m.dart('T20');
    expect(m.state.legPlayers.p1).toMatchObject({ opened: true, remaining: 140 });
  });

  it('Eröffnungsdart kann direkt das Finish sein', () => {
    const m = new Match(1, { startScore: 40, inRule: 'double' });
    m.dart('D20');
    expect(m.state.phase).toBe('finished');
  });

  it('der Öffnungsstatus bleibt über Aufnahmen erhalten', () => {
    const m = new Match(2, { startScore: 100, inRule: 'double' });
    m.turn('D10');
    m.turn('S20');
    m.turn('S5');
    const s = m.state;
    expect(s.legPlayers.p1).toMatchObject({ opened: true, remaining: 75 });
    expect(s.legPlayers.p2).toMatchObject({ opened: false, remaining: 100 });
  });

  it('Bust in der Eröffnungsaufnahme macht die Öffnung rückgängig', () => {
    const m = new Match(2, { startScore: 40, inRule: 'double' });
    m.darts('D5', 'T20'); // opens (30 left), T20 busts → back to start of turn
    expect(m.state.legPlayers.p1).toMatchObject({ remaining: 40, opened: false });
    expect(m.lastTurn.darts[0]).toMatchObject({ opening: true });
  });
});
