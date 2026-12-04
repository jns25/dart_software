import { describe, expect, it } from 'vitest';
import {
  checkoutDisplay,
  gameEventSchema,
  playerInfoSchema,
  segmentLabel,
  x01ConfigSchema,
} from '../src';
import type { CheckoutSlot } from '../src';
import { Match } from './helpers';

const summary = (slots: CheckoutSlot[]) =>
  slots.map((s) => (s.kind === 'empty' ? '-' : `${s.kind[0]}:${segmentLabel(s.segment)}`));

describe('Schemas', () => {
  it('Standard-Konfiguration: 501, Straight In, Double Out, ein Leg', () => {
    expect(x01ConfigSchema.parse({})).toEqual({
      startScore: 501,
      inRule: 'straight',
      outRule: 'double',
      legsToWin: 1,
      setsToWin: null,
      continuePlaying: false,
      roundLimit: null,
      startOrder: 'fixed',
      seed: 0,
    });
  });

  it('lehnt unsinnige Konfigurationen ab', () => {
    expect(x01ConfigSchema.safeParse({ startScore: 1 }).success).toBe(false);
    expect(x01ConfigSchema.safeParse({ legsToWin: 0 }).success).toBe(false);
    expect(x01ConfigSchema.safeParse({ outRule: 'triple' }).success).toBe(false);
    expect(x01ConfigSchema.safeParse({ roundLimit: 0 }).success).toBe(false);
  });

  it('Spielerinfo braucht ID und Namen', () => {
    expect(playerInfoSchema.safeParse({ id: 'a', name: 'Anna' }).success).toBe(true);
    expect(playerInfoSchema.safeParse({ id: '', name: 'Anna' }).success).toBe(false);
    expect(playerInfoSchema.safeParse({ id: 'a', name: 'Anna', startScore: 1 }).success).toBe(
      false,
    );
  });

  it('validiert Events', () => {
    const ok = gameEventSchema.safeParse({
      seq: 2,
      type: 'DartThrown',
      segment: { sector: 20, ring: 'T' },
      source: 'autodarts',
    });
    expect(ok.success).toBe(true);
    for (const bad of [
      { seq: 2, type: 'DartThrown', segment: { sector: 21, ring: 'T' }, source: 'autodarts' },
      { seq: 2, type: 'DartThrown', segment: { sector: 20, ring: 'T' }, source: 'bluetooth' },
      { seq: 0, type: 'BoardCleared' },
      { seq: 3, type: 'Unbekannt' },
      { seq: 3, type: 'TurnEnded', reason: 'three-darts' },
    ]) {
      expect(gameEventSchema.safeParse(bad).success).toBe(false);
    }
    expect(gameEventSchema.safeParse({ seq: 4, type: 'Undo', targetSeq: 2 }).success).toBe(true);
    expect(gameEventSchema.safeParse({ seq: 5, type: 'MatchAborted' }).success).toBe(true);
    expect(
      gameEventSchema.safeParse({
        seq: 6,
        type: 'DartAdded',
        segment: { sector: 0, ring: 'MISS' },
        source: 'manual',
        afterSeq: null,
      }).success,
    ).toBe(true);
  });

  it('von der Test-Hilfe erzeugte Events sind schema-konform', () => {
    const m = new Match(2, { startScore: 301, legsToWin: 2 });
    const [d] = m.turn('T20', 'S5');
    m.next();
    m.correct(d as number, 'S1');
    m.remove(d as number);
    m.insert('MISS', null);
    m.undoLast();
    m.abort();
    for (const e of m.events) expect(gameEventSchema.safeParse(e).success, e.type).toBe(true);
  });
});

describe('checkoutDisplay (Checkout-Leiste)', () => {
  it('zeigt drei leere Slots, wenn kein Finish möglich ist', () => {
    const d = checkoutDisplay(new Match(2).state);
    expect(summary(d.slots)).toEqual(['-', '-', '-']);
    expect(d.checkout).toBeNull();
  });

  it('zeigt das komplette Finish als Vorschlag', () => {
    const d = checkoutDisplay(new Match(1, { startScore: 170 }).state);
    expect(summary(d.slots)).toEqual(['s:T20', 's:T20', 's:BULL']);
  });

  it('rechnet nach jedem Dart mit dem tatsächlichen Wurf neu', () => {
    const m = new Match(1, { startScore: 170 });
    m.dart('T20');
    expect(summary(checkoutDisplay(m.state).slots)).toEqual(['t:T20', 's:T20', 's:BULL']);
    m.dart('T19'); // 170 - 60 - 57 = 53 with one dart left: no finish
    const d = checkoutDisplay(m.state);
    expect(summary(d.slots)).toEqual(['t:T20', 't:T19', '-']);
    expect(d.checkout).toBeNull();
    // Last dart: no finish, but S13 leaves 40 (D20) for the next turn.
    expect(d.setup).toMatchObject({ leave: 40 });
    expect(segmentLabel(d.setup?.segment as never)).toBe('S13');
  });

  it('bietet einen Setup-Dart an, wenn kein Finish geht', () => {
    const m = new Match(1, { startScore: 92 });
    m.darts('S1', 'S1'); // 90 left… two darts used, one left: 90 needs two darts
    const d = checkoutDisplay(m.state);
    expect(d.checkout).toBeNull();
    expect(d.setup).not.toBeNull();
    expect(summary(d.slots)).toEqual(['t:S1', 't:S1', '-']);
  });

  it('zeigt nach einer beendeten Aufnahme nur die geworfenen Darts', () => {
    const m = new Match(1, { startScore: 100 });
    m.darts('S1', 'S1', 'S1');
    const d = checkoutDisplay(m.state);
    expect(summary(d.slots)).toEqual(['t:S1', 't:S1', 't:S1']);
    expect(d.checkout).toBeNull();
    expect(d.setup).toBeNull();
  });

  it('berücksichtigt Double In: erst ein Eröffnungsdoppel', () => {
    const d = checkoutDisplay(new Match(1, { startScore: 40, inRule: 'double' }).state);
    expect(summary(d.slots)).toEqual(['s:D20', '-', '-']);
  });

  it('nutzt die übergebene Doppel-Präferenz', () => {
    const m = new Match(1, { startScore: 40 });
    const pref = checkoutDisplay(m.state, [8, 20]);
    expect(summary(pref.slots)).toEqual(['s:D20', '-', '-']); // one dart beats the preference
    const two = checkoutDisplay(new Match(1, { startScore: 24 }).state, [12, 8]);
    expect(summary(two.slots)).toEqual(['s:D12', '-', '-']);
  });
});
