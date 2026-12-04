import { describe, expect, it } from 'vitest';
import { nextCues } from '../src/audio/cues';
import type { CueTracker } from '../src/audio/cues';
import { manifestSchema } from '../src/audio/manager';
import { Log } from './log';

/** Feeds the log state by state and returns the cue names of the last step. */
function step(log: Log, previous: CueTracker | null) {
  const result = nextCues(previous, log.match());
  return { names: result.cues.map((c) => c.event), tracker: result.tracker, cues: result.cues };
}

describe('nextCues', () => {
  it('ist beim ersten Stand eines Spiels still (Laden, Reload, neues Spiel)', () => {
    const log = new Log().darts('T20', 'T20');
    const first = step(log, null);
    expect(first.names).toEqual([]);
    log.dart('S1');
    expect(step(log, { ...first.tracker, matchId: 'anderes' }).names).toEqual([]);
  });

  it('spielt pro neuem Dart den Ton passend zum Ring', () => {
    const log = new Log();
    let tracker = step(log, null).tracker;
    for (const [label, sound] of [
      ['S5', 'hitSingle'],
      ['D8', 'hitDouble'],
      ['T20', 'hitTriple'],
    ] as const) {
      log.dart(label);
      const result = step(log, tracker);
      expect(result.names[0]).toBe(sound);
      tracker = result.tracker;
    }
    log.clear().dart('25');
    expect(step(log, tracker).names).toContain('hitOuterBull');
  });

  it('kennt Bull und Daneben', () => {
    const log = new Log();
    const t = step(log, null).tracker;
    log.dart('Bull');
    const bull = step(log, t);
    expect(bull.names).toEqual(['hitBull']);
    log.dart('Miss');
    expect(step(log, bull.tracker).names).toEqual(['miss']);
  });

  it('meldet 100+, 140+ und 180 am Ende der Aufnahme', () => {
    for (const [darts, sound] of [
      [['T20', 'S20', 'S20'], 'ton'],
      [['T20', 'T20', 'S20'], 'ton40'],
      [['T20', 'T20', 'T20'], 'oneEighty'],
    ] as const) {
      const log = new Log();
      const tracker = step(log, null).tracker;
      log.darts(...darts);
      const { names } = step(log, tracker);
      const extra = names.filter((n) => !n.startsWith('hit'));
      // Three triple 20s add the crowd roar on top of the 180 sound.
      expect(extra).toEqual(sound === 'oneEighty' ? ['oneEighty', 'oneEightyCheer'] : [sound]);
    }
  });

  it('bleibt bei einer normalen Aufnahme ohne Zusatzton', () => {
    const log = new Log();
    const tracker = step(log, null).tracker;
    log.darts('S20', 'S5', 'S1');
    expect(step(log, tracker).names.filter((n) => !n.startsWith('hit'))).toEqual([]);
  });

  it('meldet Überworfen', () => {
    const log = new Log(2, { startScore: 40 });
    const tracker = step(log, null).tracker;
    log.dart('T20');
    const { names } = step(log, tracker);
    expect(names).toContain('bust');
  });

  it('meldet den Spielerwechsel erst beim Ziehen der Darts', () => {
    const log = new Log();
    let tracker = step(log, null).tracker;
    log.darts('S1', 'S2', 'S3');
    const afterDarts = step(log, tracker);
    expect(afterDarts.names).not.toContain('nextPlayer');
    tracker = afterDarts.tracker;
    log.clear();
    expect(step(log, tracker).names).toEqual(['nextPlayer']);
  });

  it('spielt Checkout und dann Leg gewonnen, bei Spielende Spiel gewonnen', () => {
    const log = new Log(2, { startScore: 40, legsToWin: 2 });
    let tracker = step(log, null).tracker;
    log.dart('D20');
    const first = step(log, tracker);
    expect(first.names.filter((n) => !n.startsWith('hit'))).toEqual(['checkout', 'legWon']);
    tracker = first.tracker;
    log.clear();
    tracker = step(log, tracker).tracker;
    // With a fixed start order p1 opens leg 2 as well and wins the match with the next checkout.
    log.dart('D20');
    const last = step(log, tracker);
    expect(last.names).toContain('checkout');
    expect(last.names).toContain('matchWon');
    expect(last.names).not.toContain('legWon');
    expect(last.names).not.toContain('nextPlayer');
  });

  it('bleibt bei Rückgängig still und wiederholt keine alten Darts', () => {
    const log = new Log();
    let tracker = step(log, null).tracker;
    log.dart('T20');
    const thrown = step(log, tracker);
    tracker = thrown.tracker;
    log.undo(log.lastSeq);
    const undone = step(log, tracker);
    expect(undone.names).toEqual([]);
    log.dart('T20');
    // The re-thrown dart is new and sounds again, but only once.
    expect(step(log, undone.tracker).names).toEqual(['hitTriple']);
  });

  it('verzögert gleichzeitige Darts leicht, damit sie sich nicht übereinander legen', () => {
    const log = new Log();
    const tracker = step(log, null).tracker;
    log.darts('S1', 'S2');
    const { cues } = step(log, tracker);
    expect(cues[1]?.delayMs).toBeGreaterThan(cues[0]?.delayMs ?? 0);
  });
});

describe('Sound-Pack-Manifest', () => {
  it('nimmt Ereignisse mit Dateilisten an und lehnt leere Listen ab', () => {
    expect(
      manifestSchema.parse({ name: 'Retro', events: { oneEighty: ['a.wav', 'b.wav'] } }).events,
    ).toEqual({ oneEighty: ['a.wav', 'b.wav'] });
    expect(manifestSchema.safeParse({ events: { miss: [] } }).success).toBe(false);
    expect(manifestSchema.safeParse({ name: 'x' }).success).toBe(false);
  });
});
