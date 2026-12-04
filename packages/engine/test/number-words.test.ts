import { describe, expect, it } from 'vitest';
import { zahlZuWort } from '../src';

describe('zahlZuWort', () => {
  it.each([
    [0, 'null'],
    [1, 'eins'],
    [2, 'zwei'],
    [7, 'sieben'],
    [11, 'elf'],
    [12, 'zwölf'],
    [16, 'sechzehn'],
    [17, 'siebzehn'],
    [20, 'zwanzig'],
    [21, 'einundzwanzig'],
    [30, 'dreißig'],
    [32, 'zweiunddreißig'],
    [40, 'vierzig'],
    [45, 'fünfundvierzig'],
    [60, 'sechzig'],
    [81, 'einundachtzig'],
    [99, 'neunundneunzig'],
    [100, 'hundert'],
    [101, 'hunderteins'],
    [110, 'hundertzehn'],
    [140, 'hundertvierzig'],
    [141, 'hunderteinundvierzig'],
    [170, 'hundertsiebzig'],
    [180, 'hundertachtzig'],
    [200, 'zweihundert'],
    [301, 'dreihunderteins'],
    [501, 'fünfhunderteins'],
    [999, 'neunhundertneunundneunzig'],
    [1000, 'eintausend'],
    [1001, 'eintausendeins'],
    [1100, 'eintausendeinhundert'],
    [2500, 'zweitausendfünfhundert'],
    [9999, 'neuntausendneunhundertneunundneunzig'],
    [100000, 'einhunderttausend'],
    [999999, 'neunhundertneunundneunzigtausendneunhundertneunundneunzig'],
  ])('%i → %s', (n, word) => {
    expect(zahlZuWort(n)).toBe(word);
  });

  it('lehnt ungültige Eingaben ab', () => {
    expect(() => zahlZuWort(-1)).toThrow(RangeError);
    expect(() => zahlZuWort(1.5)).toThrow(RangeError);
    expect(() => zahlZuWort(1_000_000)).toThrow(RangeError);
    expect(() => zahlZuWort(Number.NaN)).toThrow(RangeError);
  });

  it('liefert für alle Aufnahmen 0–180 und Reste bis 501 ein Wort', () => {
    for (let n = 0; n <= 501; n++) {
      expect(zahlZuWort(n)).toMatch(/^[a-zäöüß]+$/);
    }
  });
});
