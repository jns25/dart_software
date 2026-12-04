import { describe, expect, it } from 'vitest';
import { dartSpoken, fillTemplate, nextAnnouncements } from '../src/audio/announce';
import type { AnnounceContext } from '../src/audio/announce';
import { nextCues } from '../src/audio/cues';
import type { CueTracker } from '../src/audio/cues';
import { mergeSettings } from '../src/lib/settings';
import { DEFAULT_SPEECH, parseSpeechSettings } from '../src/lib/speech-settings';
import type { SpeechSettings } from '../src/lib/speech-settings';
import { Log } from './log';

function context(overrides: Partial<SpeechSettings> = {}): AnnounceContext {
  return {
    names: new Map([
      ['p1', 'Jonas'],
      ['p2', 'Lisa'],
    ]),
    speech: { ...DEFAULT_SPEECH, ...overrides },
  };
}

/** Plays the log up to now and returns what would be said for the newest part. */
function sayAfter(log: Log, before: CueTracker | null, ctx = context()) {
  const match = log.match();
  return {
    lines: nextAnnouncements(before, match, ctx),
    tracker: nextCues(before, match).tracker,
  };
}

function start(log: Log): CueTracker {
  return nextCues(null, log.match()).tracker;
}

describe('fillTemplate', () => {
  it('setzt Namen ein und spricht Zahlen als Wörter', () => {
    expect(fillTemplate('{name}, du brauchst {rest}.', { name: 'Jonas', rest: 32 })).toBe(
      'Jonas, du brauchst zweiunddreißig.',
    );
    expect(fillTemplate('{rest}', { rest: 141 })).toBe('hunderteinundvierzig');
    expect(fillTemplate('Hallo {name} {unbekannt}', { name: 'A' })).toBe('Hallo A {unbekannt}');
    expect(fillTemplate('{name}', {})).toBe('{name}');
  });
});

describe('dartSpoken', () => {
  it('nennt jeden Ring', () => {
    expect(dartSpoken({ sector: 20, ring: 'T' })).toBe('Triple zwanzig');
    expect(dartSpoken({ sector: 16, ring: 'D' })).toBe('Double sechzehn');
    expect(dartSpoken({ sector: 5, ring: 'S' })).toBe('Single fünf');
    expect(dartSpoken({ sector: 25, ring: 'SB' })).toBe('Fünfundzwanzig');
    expect(dartSpoken({ sector: 25, ring: 'DB' })).toBe('Bull');
    expect(dartSpoken({ sector: 0, ring: 'MISS' })).toBe('Daneben');
  });
});

describe('nextAnnouncements', () => {
  it('sagt nach drei Darts nur die Summe, dann beim nächsten Spieler Name und Rest', () => {
    const log = new Log();
    let tracker = start(log);
    log.darts('T20', 'T20', 'T20');
    const sum = sayAfter(log, tracker);
    expect(sum.lines).toEqual(['Hundertachtzig!']);
    tracker = sum.tracker;
    log.clear();
    expect(sayAfter(log, tracker).lines).toEqual(['Lisa, du brauchst fünfhunderteins.']);
  });

  it('sagt den Rest des Spielers, der dran kommt, mit dem Aussprachenamen', () => {
    const log = new Log();
    let tracker = start(log);
    log.darts('T20', 'T20', 'T20');
    tracker = sayAfter(log, tracker).tracker;
    log.clear();
    tracker = sayAfter(log, tracker).tracker;
    log.darts('S20', 'S5', 'S1');
    log.clear();
    const lines = sayAfter(log, tracker).lines;
    expect(lines).toEqual(['Sechsundzwanzig.', 'Jonas, du brauchst dreihunderteinundzwanzig.']);
  });

  it('setzt kleine Punktzahlen mit Punkt statt Ausrufezeichen', () => {
    const log = new Log();
    const tracker = start(log);
    log.darts('S20', 'S5', 'S1');
    expect(sayAfter(log, tracker).lines).toEqual(['Sechsundzwanzig.']);
  });

  it('sagt auch Null an', () => {
    const log = new Log();
    const tracker = start(log);
    log.darts('Miss', 'Miss', 'Miss');
    expect(sayAfter(log, tracker).lines).toEqual(['Null.']);
  });

  it('sagt bei Bust nur „Überworfen“, den Rest erst beim nächsten Spieler', () => {
    const log = new Log(2, { startScore: 40 });
    let tracker = start(log);
    log.dart('T20');
    const bust = sayAfter(log, tracker);
    expect(bust.lines).toEqual(['Überworfen!']);
    tracker = bust.tracker;
    log.clear();
    expect(sayAfter(log, tracker).lines).toEqual(['Lisa, du brauchst vierzig.']);
  });

  it('ruft bei einem frisch angelegten Spiel den ersten Spieler auf', () => {
    const log = new Log();
    expect(sayAfter(log, null).lines).toEqual(['Jonas, du brauchst fünfhunderteins.']);
    expect(sayAfter(log, { ...start(log), matchId: 'anderes' }).lines).toEqual([
      'Jonas, du brauchst fünfhunderteins.',
    ]);
  });

  it('sagt beim Checkout keine Punkte, sondern das Ergebnis', () => {
    const log = new Log(2, { startScore: 40 });
    const tracker = start(log);
    log.dart('D20');
    expect(sayAfter(log, tracker).lines).toEqual(['Leg und Match, Jonas!']);
  });

  it('unterscheidet Leg und Spiel und ruft danach den Anwurf des nächsten Legs auf', () => {
    const log = new Log(2, { startScore: 40, legsToWin: 2 });
    let tracker = start(log);
    log.dart('D20');
    const won = sayAfter(log, tracker);
    expect(won.lines).toEqual(['Spiel, Jonas!']);
    tracker = won.tracker;
    log.clear();
    expect(sayAfter(log, tracker).lines).toEqual(['Jonas, du brauchst vierzig.']);
  });

  it('sagt einzelne Darts, wenn gewünscht', () => {
    const log = new Log();
    const tracker = start(log);
    log.dart('T20');
    const ctx = context({ say: { ...DEFAULT_SPEECH.say, darts: true } });
    expect(sayAfter(log, tracker, ctx).lines).toEqual(['Triple zwanzig']);
  });

  it('beachtet die einzelnen Schalter und den Hauptschalter', () => {
    const log = new Log();
    let tracker = start(log);
    log.darts('T20', 'T20', 'T20');
    const noScore = context({ say: { ...DEFAULT_SPEECH.say, score: false } });
    expect(sayAfter(log, tracker, noScore).lines).toEqual([]);
    tracker = sayAfter(log, tracker).tracker;
    log.clear();
    const noRest = context({ say: { ...DEFAULT_SPEECH.say, rest: false } });
    expect(sayAfter(log, tracker, noRest).lines).toEqual([]);
    const off = context({ enabled: false });
    expect(sayAfter(log, tracker, off).lines).toEqual([]);
  });

  it('nutzt eigene Vorlagen', () => {
    const log = new Log();
    let tracker = start(log);
    log.darts('S1', 'S1', 'S1');
    tracker = sayAfter(log, tracker).tracker;
    log.clear();
    const ctx = context({
      templates: { ...DEFAULT_SPEECH.templates, rest: '{name} hat noch {rest}' },
    });
    expect(sayAfter(log, tracker, ctx).lines).toEqual(['Lisa hat noch fünfhunderteins']);
  });

  it('bleibt beim Laden eines laufenden Spiels und bei Rückgängig still', () => {
    const log = new Log().darts('T20', 'T20', 'T20');
    expect(sayAfter(log, null).lines).toEqual([]);
    const tracker = start(log);
    expect(sayAfter(log, { ...tracker, matchId: 'anderes' }).lines).toEqual([]);
    log.undo(log.lastSeq);
    expect(sayAfter(log, tracker).lines).toEqual([]);
  });

  it('fällt ohne Aussprachenamen auf den Spielernamen zurück', () => {
    const log = new Log();
    let tracker = start(log);
    log.darts('S1', 'S1', 'S1');
    tracker = sayAfter(log, tracker).tracker;
    log.clear();
    const lines = sayAfter(log, tracker, { names: new Map(), speech: DEFAULT_SPEECH }).lines;
    expect(lines[0]).toBe('S2, du brauchst fünfhunderteins.');
  });
});

describe('Sprecher-Einstellungen', () => {
  it('haben sinnvolle Standardwerte', () => {
    expect(DEFAULT_SPEECH).toMatchObject({ enabled: true, voice: '' });
    expect(DEFAULT_SPEECH.say).toMatchObject({
      score: true,
      rest: true,
      darts: false,
    });
  });

  it('ersetzen kaputte Werte einzeln, ohne den Rest zurückzusetzen', () => {
    const parsed = parseSpeechSettings({
      enabled: false,
      volume: 7,
      rate: 'schnell',
      say: { score: false },
      templates: { rest: '', bust: 'Oje!' },
    });
    expect(parsed.enabled).toBe(false);
    expect(parsed.volume).toBe(DEFAULT_SPEECH.volume);
    expect(parsed.rate).toBe(DEFAULT_SPEECH.rate);
    expect(parsed.say.score).toBe(false);
    expect(parsed.say.rest).toBe(true);
    expect(parsed.templates.rest).toBe(DEFAULT_SPEECH.templates.rest);
    expect(parsed.templates.bust).toBe('Oje!');
    expect(parseSpeechSettings('Unsinn')).toEqual(DEFAULT_SPEECH);
  });

  it('kommen über mergeSettings in die Einstellungen', () => {
    expect(mergeSettings({ speech: { volume: 0.4 } }).speech.volume).toBe(0.4);
    expect(mergeSettings({}).speech).toEqual(DEFAULT_SPEECH);
  });
});
