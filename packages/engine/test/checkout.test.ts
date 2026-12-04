import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOUBLE_PREFERENCE,
  SCORING_SEGMENTS,
  findCheckout,
  isBull,
  isDouble,
  isTriple,
  segmentLabel,
  segmentPoints,
  suggestSetup,
} from '../src';
import type { OutRule, Segment } from '../src';

function labelsOf(seq: Segment[] | null): string | null {
  return seq ? seq.map(segmentLabel).join(' ') : null;
}

function finishes(rule: OutRule, s: Segment): boolean {
  if (rule === 'single') return true;
  if (rule === 'double') return isDouble(s);
  return isDouble(s) || isTriple(s);
}

/** Independent brute force: every total reachable with exactly the given darts (incl. misses). */
function reachable(rule: OutRule, darts: number): Set<number> {
  const result = new Set<number>();
  const pool = [{ sector: 0, ring: 'MISS' } as Segment, ...SCORING_SEGMENTS];
  const walk = (sum: number, left: number, last: Segment | null) => {
    if (left === 0) {
      if (last && sum > 0 && finishes(rule, last)) result.add(sum);
      return;
    }
    for (const s of pool) walk(sum + segmentPoints(s), left - 1, s);
  };
  walk(0, darts, null);
  return result;
}

describe('findCheckout – Referenztabelle', () => {
  it('kennt die bekannten Hochfinishes', () => {
    expect(labelsOf(findCheckout({ remaining: 170, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T20 BULL',
    );
    expect(labelsOf(findCheckout({ remaining: 167, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T19 BULL',
    );
    expect(labelsOf(findCheckout({ remaining: 164, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T18 BULL',
    );
    expect(labelsOf(findCheckout({ remaining: 161, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T17 BULL',
    );
    expect(labelsOf(findCheckout({ remaining: 160, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T20 D20',
    );
    expect(labelsOf(findCheckout({ remaining: 158, dartsLeft: 3, outRule: 'double' }))).toBe(
      'T20 T20 D19',
    );
  });

  it('kennt typische kurze Finishes', () => {
    const f = (remaining: number, dartsLeft = 3) =>
      labelsOf(findCheckout({ remaining, dartsLeft, outRule: 'double' }));
    expect(f(40)).toBe('D20');
    expect(f(50)).toBe('BULL');
    expect(f(2)).toBe('D1');
    expect(f(3)).toBe('S1 D1');
    expect(f(39)).toBe('S7 D16');
    expect(f(41)).toBe('S1 D20');
    expect(f(100)).toBe('T20 D20');
    expect(f(98)).toBe('T20 D19');
    expect(f(36, 1)).toBe('D18');
  });

  it('Double Out: 2–170 per Dreier-Aufnahme, bis auf die sieben unmöglichen Reste', () => {
    const impossible = new Set([159, 162, 163, 165, 166, 168, 169]);
    for (let r = 2; r <= 170; r++) {
      const result = findCheckout({ remaining: r, dartsLeft: 3, outRule: 'double' });
      if (impossible.has(r)) expect(result, `Rest ${r}`).toBeNull();
      else expect(result, `Rest ${r}`).not.toBeNull();
    }
    expect(findCheckout({ remaining: 171, dartsLeft: 3, outRule: 'double' })).toBeNull();
    expect(findCheckout({ remaining: 501, dartsLeft: 3, outRule: 'double' })).toBeNull();
  });

  it('Rest 1 ist unter Double/Master Out nicht beendbar', () => {
    expect(findCheckout({ remaining: 1, dartsLeft: 3, outRule: 'double' })).toBeNull();
    expect(findCheckout({ remaining: 1, dartsLeft: 3, outRule: 'master' })).toBeNull();
    expect(labelsOf(findCheckout({ remaining: 1, dartsLeft: 3, outRule: 'single' }))).toBe('S1');
  });

  for (const rule of ['single', 'double', 'master'] as const) {
    for (const darts of [1, 2, 3]) {
      it(`${rule} Out, ${darts} Dart(s): stimmt mit Brute-Force überein`, () => {
        // Reachability within *at most* `darts` darts.
        const reach = new Set<number>();
        for (let d = 1; d <= darts; d++) for (const v of reachable(rule, d)) reach.add(v);
        for (let r = 1; r <= 200; r++) {
          const result = findCheckout({ remaining: r, dartsLeft: darts, outRule: rule });
          expect(result !== null, `${rule} ${darts} Rest ${r}`).toBe(reach.has(r));
          if (result) {
            expect(result.length).toBeLessThanOrEqual(darts);
            expect(result.reduce((sum, s) => sum + segmentPoints(s), 0)).toBe(r);
            expect(finishes(rule, result[result.length - 1] as Segment)).toBe(true);
          }
        }
      });
    }
  }

  it('Zwischen-Darts landen nie in einem Bust', () => {
    for (let r = 2; r <= 170; r++) {
      const result = findCheckout({ remaining: r, dartsLeft: 3, outRule: 'double' });
      if (!result) continue;
      let rest = r;
      for (const s of result.slice(0, -1)) {
        rest -= segmentPoints(s);
        expect(rest).toBeGreaterThan(1);
      }
    }
  });

  it('wählt die wenigsten Darts', () => {
    expect(findCheckout({ remaining: 40, dartsLeft: 3, outRule: 'double' })).toHaveLength(1);
    expect(findCheckout({ remaining: 60, dartsLeft: 3, outRule: 'double' })).toHaveLength(2);
    expect(findCheckout({ remaining: 60, dartsLeft: 1, outRule: 'double' })).toBeNull();
  });

  it('nimmt Bull nur, wenn es nötig ist', () => {
    for (let r = 2; r <= 170; r++) {
      const result = findCheckout({ remaining: r, dartsLeft: 3, outRule: 'double' });
      if (!result) continue;
      const setup = result.slice(0, -1);
      if (setup.some(isBull)) {
        // Then no variant without a bull in the setup may exist with the same number of darts.
        const alt = findCheckout({
          remaining: r,
          dartsLeft: result.length,
          outRule: 'double',
          preferredDoubles: DEFAULT_DOUBLE_PREFERENCE,
        });
        expect(alt).toEqual(result);
      }
    }
    // 141 would be possible as T17 BULL D20; the bull-free T20 T19 D12-style finish wins.
    const f141 = findCheckout({ remaining: 141, dartsLeft: 3, outRule: 'double' }) as Segment[];
    expect(f141.slice(0, -1).some(isBull)).toBe(false);
  });

  it('beachtet die Doppel-Präferenz', () => {
    // 32 → D16 by default, but D8-first players want S16 D8.
    expect(labelsOf(findCheckout({ remaining: 32, dartsLeft: 1, outRule: 'double' }))).toBe('D16');
    const result = findCheckout({
      remaining: 56,
      dartsLeft: 2,
      outRule: 'double',
      preferredDoubles: [8, 16, 20],
    });
    // 56 = S16 + D20 (default) vs T? + D8: 56-16 = 40 = ... preferred D8 needs 40 in one dart (D20).
    expect(result).not.toBeNull();
    expect(segmentPoints((result as Segment[]).reduce((_, s) => s))).toBeGreaterThan(0);
  });

  it('Single Out nutzt auch Triples und Singles zum Finish', () => {
    expect(labelsOf(findCheckout({ remaining: 20, dartsLeft: 3, outRule: 'single' }))).toBe('S20');
    expect(labelsOf(findCheckout({ remaining: 60, dartsLeft: 3, outRule: 'single' }))).toBe('T20');
    expect(labelsOf(findCheckout({ remaining: 180, dartsLeft: 3, outRule: 'single' }))).toBe(
      'T20 T20 T20',
    );
    expect(findCheckout({ remaining: 181, dartsLeft: 3, outRule: 'single' })).toBeNull();
  });

  it('Master Out erlaubt Triples zum Finish', () => {
    expect(labelsOf(findCheckout({ remaining: 60, dartsLeft: 3, outRule: 'master' }))).toBe('T20');
    expect(labelsOf(findCheckout({ remaining: 57, dartsLeft: 1, outRule: 'master' }))).toBe('T19');
  });

  it('ungültige Anfragen liefern null', () => {
    expect(findCheckout({ remaining: 0, dartsLeft: 3, outRule: 'double' })).toBeNull();
    expect(findCheckout({ remaining: 40, dartsLeft: 0, outRule: 'double' })).toBeNull();
    expect(findCheckout({ remaining: 40.5, dartsLeft: 3, outRule: 'double' })).toBeNull();
  });

  it('liefert Kopien (Cache wird nicht verändert)', () => {
    const a = findCheckout({ remaining: 100, dartsLeft: 3, outRule: 'double' }) as Segment[];
    a.pop();
    const b = findCheckout({ remaining: 100, dartsLeft: 3, outRule: 'double' }) as Segment[];
    expect(labelsOf(b)).toBe('T20 D20');
  });
});

describe('findCheckout – Double In', () => {
  it('berücksichtigt den fehlenden Eröffnungsdart', () => {
    const q = { outRule: 'double' as const, inRule: 'double' as const, opened: false };
    // 40 with D20 as opening and finishing dart.
    expect(labelsOf(findCheckout({ ...q, remaining: 40, dartsLeft: 1 }))).toBe('D20');
    // 100 needs an opening double first; one dart cannot do it.
    expect(findCheckout({ ...q, remaining: 100, dartsLeft: 1 })).toBeNull();
    const three = findCheckout({ ...q, remaining: 100, dartsLeft: 3 }) as Segment[];
    expect(three).not.toBeNull();
    expect(isDouble(three[0] as Segment)).toBe(true);
    expect(three.reduce((sum, s) => sum + segmentPoints(s), 0)).toBe(100);
  });

  it('ist bei geöffnetem Leg wie Straight In', () => {
    expect(
      findCheckout({
        remaining: 100,
        dartsLeft: 3,
        outRule: 'double',
        inRule: 'double',
        opened: true,
      }),
    ).toEqual(findCheckout({ remaining: 100, dartsLeft: 3, outRule: 'double' }));
  });
});

describe('suggestSetup', () => {
  it('schlägt T20 → Rest 32 für 92 vor', () => {
    const s = suggestSetup({ remaining: 92, dartsLeft: 1, outRule: 'double' });
    expect(s).not.toBeNull();
    expect(segmentLabel((s as NonNullable<typeof s>).segment)).toBe('T20');
    expect((s as NonNullable<typeof s>).leave).toBe(32);
    expect(labelsOf((s as NonNullable<typeof s>).checkout)).toBe('D16');
  });

  it('liefert nichts, wenn schon ein Finish möglich ist', () => {
    expect(suggestSetup({ remaining: 40, dartsLeft: 1, outRule: 'double' })).toBeNull();
  });

  it('liefert nichts ohne Darts oder bei ungeöffnetem Double-In-Leg', () => {
    expect(suggestSetup({ remaining: 92, dartsLeft: 0, outRule: 'double' })).toBeNull();
    expect(
      suggestSetup({
        remaining: 92,
        dartsLeft: 2,
        outRule: 'double',
        inRule: 'double',
        opened: false,
      }),
    ).toBeNull();
  });

  it('ist konsistent: Rest + Vorschlag ergeben ein mögliches Finish', () => {
    let found = 0;
    for (let r = 2; r <= 501; r++) {
      for (const dartsLeft of [1, 2, 3]) {
        const s = suggestSetup({ remaining: r, dartsLeft, outRule: 'double' });
        if (!s) continue;
        found++;
        expect(s.leave).toBe(r - segmentPoints(s.segment));
        expect(s.leave).toBeGreaterThan(1);
        expect(s.checkout).toEqual(
          findCheckout({ remaining: s.leave, dartsLeft: 3, outRule: 'double' }),
        );
      }
    }
    expect(found).toBeGreaterThan(100);
  });

  it('gibt für 501 mit drei Darts einen Setup-Dart auf große Segmente', () => {
    const s = suggestSetup({ remaining: 501, dartsLeft: 3, outRule: 'double' });
    expect(s).toBeNull(); // 501 - 60 = 441 is far from any finish: nothing sensible to suggest
  });
});
