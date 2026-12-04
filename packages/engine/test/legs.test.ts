import { describe, expect, it } from 'vitest';
import type { MatchState } from '../src';
import { Match, winLeg } from './helpers';

function types(s: MatchState): string[] {
  return s.derived.map((d) => d.type);
}

describe('Leg, Set und Match', () => {
  it('ein Leg endet mit dem Checkout und beendet das Match', () => {
    const m = new Match(2, { startScore: 170 });
    m.darts('T20', 'T20', 'BULL');
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchWinnerId).toBe('p1');
    expect(s.matchResult).toEqual({
      winnerId: 'p1',
      ranking: [
        { playerId: 'p1', rank: 1, setsWon: 0, legsWon: 1 },
        { playerId: 'p2', rank: 2, setsWon: 0, legsWon: 0 },
      ],
    });
    expect(s.legResults).toEqual([
      {
        legNo: 1,
        setNo: 1,
        winnerId: 'p1',
        reason: 'checkout',
        ranking: [
          { playerId: 'p1', rank: 1, remaining: 0, finished: true },
          { playerId: 'p2', rank: 2, remaining: 170, finished: false },
        ],
      },
    ]);
    expect(m.lastTurn).toMatchObject({ endReason: 'checkout', closed: true, scored: 170 });
    expect(types(s)).toEqual(['LegStarted', 'TurnEnded', 'PlayerFinished', 'LegWon', 'MatchEnded']);
  });

  it('Darts und Takeout nach dem Match-Ende werden ignoriert', () => {
    const m = new Match(2, { startScore: 40 });
    m.dart('D20');
    m.clear();
    expect(m.state.warnings).toEqual([]);
    const id = m.dart('T20');
    m.next();
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.warnings.map((w) => [w.seq, w.code])).toEqual([
      [id, 'event-after-end'],
      [id + 1, 'event-after-end'],
    ]);
  });

  it('mehrere Legs: erst der Takeout startet das nächste Leg', () => {
    const m = new Match(2, { startScore: 40, legsToWin: 2 });
    m.dart('D20');
    let s = m.state;
    expect(s.phase).toBe('awaiting-takeout');
    expect(s.legOver).toBe(true);
    expect(s.legWinnerId).toBe('p1');
    expect(s.legsWon).toEqual({ p1: 1, p2: 0 });
    expect(s.matchWinnerId).toBeNull();
    m.dart('T20'); // still on the board: extra dart
    expect(m.state.warnings.map((w) => w.code)).toEqual(['extra-dart']);
    m.clear();
    s = m.state;
    expect(s.legNo).toBe(2);
    expect(s.legOver).toBe(false);
    expect(s.phase).toBe('throwing');
    expect(s.legPlayers.p1).toMatchObject({ remaining: 40, finishedRank: null, turnsTaken: 0 });
    expect(s.legWinnerId).toBeNull();
    m.dart('D20');
    m.clear();
    expect(m.state.phase).toBe('finished');
    expect(m.state.matchResult?.winnerId).toBe('p1');
    expect(m.state.legResults).toHaveLength(2);
  });

  it('Sets: first to 2 Sets, jeweils first to 2 Legs', () => {
    const m = new Match(2, { startScore: 40, legsToWin: 2, setsToWin: 2 });
    winLeg(m, 'p1');
    winLeg(m, 'p1'); // set 1 → p1
    let s = m.state;
    expect(s.setsWon).toEqual({ p1: 1, p2: 0 });
    expect(s.legsWon).toEqual({ p1: 0, p2: 0 });
    expect(s.setNo).toBe(2);
    expect(s.legNo).toBe(3);
    winLeg(m, 'p2');
    winLeg(m, 'p2'); // set 2 → p2
    s = m.state;
    expect(s.setsWon).toEqual({ p1: 1, p2: 1 });
    expect(s.setNo).toBe(3);
    expect(s.phase).toBe('throwing');
    winLeg(m, 'p1');
    winLeg(m, 'p1'); // set 3 → p1, match
    s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchResult).toEqual({
      winnerId: 'p1',
      ranking: [
        { playerId: 'p1', rank: 1, setsWon: 2, legsWon: 4 },
        { playerId: 'p2', rank: 2, setsWon: 1, legsWon: 2 },
      ],
    });
    expect(s.legResults.map((l) => [l.legNo, l.setNo, l.winnerId])).toEqual([
      [1, 1, 'p1'],
      [2, 1, 'p1'],
      [3, 2, 'p2'],
      [4, 2, 'p2'],
      [5, 3, 'p1'],
      [6, 3, 'p1'],
    ]);
    expect(types(s).filter((t) => t === 'SetWon')).toHaveLength(3);
    expect(types(s).filter((t) => t === 'LegWon')).toHaveLength(6);
    expect(types(s).at(-1)).toBe('MatchEnded');
  });

  it('abgebrochenes Match nimmt keine Darts mehr an', () => {
    const m = new Match(2);
    m.dart('S20');
    m.abort();
    const id = m.dart('S20');
    m.abort();
    const s = m.state;
    expect(s.phase).toBe('aborted');
    expect(s.legPlayers.p1?.remaining).toBe(481);
    expect(s.warnings).toEqual([expect.objectContaining({ seq: id, code: 'event-after-end' })]);
  });

  it('ein beendetes Match lässt sich nicht mehr abbrechen', () => {
    const m = new Match(1, { startScore: 40 });
    m.dart('D20');
    m.abort();
    expect(m.state.phase).toBe('finished');
  });
});

describe('Startreihenfolge', () => {
  it('fixed: immer der erste Spieler', () => {
    const m = new Match(2, { startScore: 40, legsToWin: 3, startOrder: 'fixed' });
    winLeg(m, 'p2');
    expect(m.state.starterId).toBe('p1');
    winLeg(m, 'p2');
    expect(m.state.starterId).toBe('p1');
  });

  it('rotate: der Beginn wandert reihum', () => {
    const m = new Match(3, { startScore: 40, legsToWin: 5, startOrder: 'rotate' });
    const starters: string[] = [m.state.starterId];
    for (let i = 0; i < 4; i++) {
      winLeg(m, 'p1');
      starters.push(m.state.starterId);
    }
    expect(starters).toEqual(['p1', 'p2', 'p3', 'p1', 'p2']);
    expect(m.state.legOrder).toEqual(['p2', 'p3', 'p1']);
  });

  it('loser-starts: der Letzte des vorigen Legs beginnt', () => {
    const m = new Match(3, { startScore: 40, legsToWin: 2, startOrder: 'loser-starts' });
    expect(m.state.starterId).toBe('p1');
    m.turn('S1'); // p1: 39
    m.dart('D20'); // p2 wins the leg; p3 never threw (40) → last
    m.clear();
    const s = m.state;
    expect(s.legResults[0]?.ranking.map((r) => r.playerId)).toEqual(['p2', 'p1', 'p3']);
    expect(s.starterId).toBe('p3');
    expect(s.legOrder).toEqual(['p3', 'p1', 'p2']);
  });

  it('random: deterministisch aus dem Seed, nicht immer derselbe', () => {
    const play = (seed: number) => {
      const m = new Match(4, { startScore: 40, legsToWin: 9, startOrder: 'random', seed });
      const starters = [m.state.starterId];
      for (let i = 0; i < 7; i++) {
        winLeg(m, m.state.activePlayerId);
        starters.push(m.state.starterId);
      }
      return starters;
    };
    expect(play(42)).toEqual(play(42));
    expect(new Set(play(42)).size).toBeGreaterThan(1);
    expect(play(1)).not.toEqual(play(2));
  });

  it('loser-starts im ersten Leg: der erste Spieler', () => {
    expect(new Match(2, { startOrder: 'loser-starts' }).state.starterId).toBe('p1');
  });
});

describe('Platzierungen (Weiterspielen)', () => {
  it('nach dem Sieger spielen die anderen weiter, Fertige scheiden aus', () => {
    const m = new Match(3, { startScore: 40, continuePlaying: true });
    m.dart('D20');
    let s = m.state;
    expect(s.legPlayers.p1?.finishedRank).toBe(1);
    expect(s.legWinnerId).toBe('p1');
    expect(s.phase).toBe('awaiting-takeout');
    expect(s.legOver).toBe(false);
    expect(s.matchResult).toBeNull();
    m.clear();
    expect(m.state.activePlayerId).toBe('p2');
    m.turn('S1');
    expect(m.state.activePlayerId).toBe('p3'); // p1 is out of the rotation
    m.turn('S1');
    expect(m.state.activePlayerId).toBe('p2'); // …and back to p2, skipping p1
    m.dart('S1'); // p2: 38
    m.dart('D20'); // below zero: bust
    s = m.state;
    expect(m.lastTurn).toMatchObject({ playerId: 'p2', endReason: 'bust' });
    expect(s.legPlayers.p2?.remaining).toBe(39);
  });

  it('der Letzte bekommt den letzten Platz automatisch', () => {
    const m = new Match(3, { startScore: 40, continuePlaying: true });
    m.turn('D20'); // p1 rank 1
    m.dart('D20'); // p2 rank 2 → p3 is last automatically
    const s = m.state;
    expect(s.legOver).toBe(true);
    expect(s.phase).toBe('finished');
    expect(s.legResults[0]?.ranking).toEqual([
      { playerId: 'p1', rank: 1, remaining: 0, finished: true },
      { playerId: 'p2', rank: 2, remaining: 0, finished: true },
      { playerId: 'p3', rank: 3, remaining: 40, finished: false },
    ]);
    expect(s.matchResult?.ranking.map((r) => r.playerId)).toEqual(['p1', 'p2', 'p3']);
    expect(types(s).filter((t) => t === 'PlayerFinished')).toHaveLength(2);
  });

  it('Mehr-Leg-Match: nach vollständig ausgespielten Plätzen beginnt das nächste Leg', () => {
    const m = new Match(3, { startScore: 40, continuePlaying: true, legsToWin: 2 });
    m.turn('D20');
    m.dart('D20'); // leg over (p3 last), waiting for the takeout
    expect(m.state.legOver).toBe(true);
    expect(m.state.phase).toBe('awaiting-takeout');
    m.clear();
    const s = m.state;
    expect(s.legNo).toBe(2);
    expect(s.legPlayers.p1?.finishedRank).toBeNull();
    expect(s.legsWon).toEqual({ p1: 1, p2: 0, p3: 0 });
  });

  it('12 Spieler: Platzierungen bis zum letzten Platz', () => {
    const m = new Match(12, { startScore: 40, continuePlaying: true });
    for (let i = 1; i <= 10; i++) {
      m.dart('D20');
      m.clear();
      expect(m.state.legPlayers[`p${i}`]?.finishedRank).toBe(i);
      expect(m.state.phase).toBe('throwing');
    }
    expect(m.state.activePlayerId).toBe('p11');
    m.dart('D20'); // rank 11 → p12 gets rank 12 automatically
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchResult?.ranking.map((r) => r.playerId)).toEqual(
      Array.from({ length: 12 }, (_, i) => `p${i + 1}`),
    );
    expect(s.matchResult?.ranking.map((r) => r.rank)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
    expect(s.legResults[0]?.ranking.filter((r) => r.finished)).toHaveLength(11);
  });

  it('12 Spieler, die in anderer Reihenfolge ausspielen, bekommen die richtigen Plätze', () => {
    const m = new Match(12, { startScore: 40, continuePlaying: true });
    for (let i = 0; i < 12; i++) m.turn('S1'); // everybody on 39
    const order = ['p12', 'p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'];
    for (const id of order) {
      while (m.state.activePlayerId !== id) m.next();
      m.dart('S19'); // 20 left
      m.dart('D10');
      m.clear();
    }
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchResult?.winnerId).toBe('p12');
    expect(s.matchResult?.ranking.map((r) => r.playerId)).toEqual([...order, 'p1']);
  });
});

describe('Rundenlimit', () => {
  it('nach N Runden gewinnt der niedrigste Rest', () => {
    const m = new Match(2, { startScore: 100, roundLimit: 2 });
    m.turn('S20'); // p1 80
    m.turn('S10'); // p2 90
    m.turn('S1'); // p1 79
    expect(m.state.phase).toBe('throwing');
    m.turn('S1'); // p2 89 → limit reached
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.matchResult?.winnerId).toBe('p1');
    expect(s.legResults[0]).toMatchObject({
      reason: 'round-limit',
      winnerId: 'p1',
      ranking: [
        { playerId: 'p1', rank: 1, remaining: 79, finished: false },
        { playerId: 'p2', rank: 2, remaining: 89, finished: false },
      ],
    });
    expect(s.derived).toContainEqual(
      expect.objectContaining({ type: 'LegWon', playerId: 'p1', reason: 'round-limit' }),
    );
  });

  it('bei Gleichstand gewinnt, wer später geworfen hat', () => {
    const m = new Match(2, { startScore: 100, roundLimit: 1 });
    m.turn('S10');
    m.turn('S10');
    expect(m.state.matchResult?.winnerId).toBe('p2');
  });

  it('das nächste Leg beginnt sofort nach dem Limit', () => {
    const m = new Match(2, { startScore: 100, roundLimit: 1, legsToWin: 2 });
    m.turn('S10');
    m.turn('S1');
    const s = m.state;
    expect(s.phase).toBe('throwing');
    expect(s.legNo).toBe(2);
    expect(s.legsWon).toEqual({ p1: 1, p2: 0 });
    expect(s.legPlayers.p2?.remaining).toBe(100);
  });

  it('läuft noch nicht, solange jemand weniger Aufnahmen hatte', () => {
    const m = new Match(3, { startScore: 100, roundLimit: 1 });
    m.turn('S1');
    m.turn('S1');
    expect(m.state.phase).toBe('throwing');
    expect(m.state.activePlayerId).toBe('p3');
  });

  it('mit Weiterspielen: der Checkout-Sieger bleibt Sieger, der Rest wird nach Rest gereiht', () => {
    const m = new Match(3, { startScore: 40, roundLimit: 1, continuePlaying: true });
    m.turn('D20'); // p1 rank 1
    m.turn('S1'); // p2 39
    m.turn('S2'); // p3 38 → limit
    const s = m.state;
    expect(s.phase).toBe('finished');
    expect(s.legResults[0]).toMatchObject({
      reason: 'checkout',
      winnerId: 'p1',
      ranking: [
        { playerId: 'p1', rank: 1, finished: true },
        { playerId: 'p3', rank: 2, remaining: 38, finished: false },
        { playerId: 'p2', rank: 3, remaining: 39, finished: false },
      ],
    });
  });
});
