import { describe, expect, it } from 'vitest';
import { applyDart, isValidIn, isValidOut } from '../src';
import type { DartRules } from '../src';
import { seg } from './helpers';

const std: DartRules = { inRule: 'straight', outRule: 'double' };

describe('isValidIn / isValidOut', () => {
  it('Straight In: alles zählt', () => {
    expect(isValidIn('straight', seg('S1'))).toBe(true);
    expect(isValidIn('straight', seg('MISS'))).toBe(true);
  });
  it('Double In: nur Doppel und Bull', () => {
    expect(isValidIn('double', seg('D1'))).toBe(true);
    expect(isValidIn('double', seg('BULL'))).toBe(true);
    expect(isValidIn('double', seg('T20'))).toBe(false);
    expect(isValidIn('double', seg('25'))).toBe(false);
    expect(isValidIn('double', seg('S20'))).toBe(false);
  });
  it('Master In: Doppel, Triple und Bull', () => {
    expect(isValidIn('master', seg('D1'))).toBe(true);
    expect(isValidIn('master', seg('T1'))).toBe(true);
    expect(isValidIn('master', seg('BULL'))).toBe(true);
    expect(isValidIn('master', seg('25'))).toBe(false);
    expect(isValidIn('master', seg('S1'))).toBe(false);
  });
  it('Out-Regeln', () => {
    expect(isValidOut('single', seg('S1'))).toBe(true);
    expect(isValidOut('double', seg('D1'))).toBe(true);
    expect(isValidOut('double', seg('BULL'))).toBe(true);
    expect(isValidOut('double', seg('T1'))).toBe(false);
    expect(isValidOut('double', seg('25'))).toBe(false);
    expect(isValidOut('master', seg('T1'))).toBe(true);
    expect(isValidOut('master', seg('D1'))).toBe(true);
    expect(isValidOut('master', seg('S1'))).toBe(false);
  });
});

describe('applyDart', () => {
  it('zieht Punkte ab', () => {
    const r = applyDart(501, true, seg('T20'), std);
    expect(r).toMatchObject({ remaining: 441, scored: 60, bust: false, checkout: false });
  });

  it('Miss zieht nichts ab', () => {
    expect(applyDart(100, true, seg('MISS'), std)).toMatchObject({
      remaining: 100,
      scored: 0,
      bust: false,
    });
  });

  it('Bust unter Null', () => {
    expect(applyDart(30, true, seg('T20'), std)).toMatchObject({
      bust: true,
      remaining: 30,
      scored: 0,
    });
  });

  it('Bust bei Rest 1 unter Double/Master Out, nicht unter Single Out', () => {
    expect(applyDart(21, true, seg('S20'), std).bust).toBe(true);
    expect(applyDart(21, true, seg('S20'), { inRule: 'straight', outRule: 'master' }).bust).toBe(
      true,
    );
    const single = applyDart(21, true, seg('S20'), { inRule: 'straight', outRule: 'single' });
    expect(single).toMatchObject({ bust: false, remaining: 1 });
  });

  it('Checkout nur mit gültigem Finish-Dart', () => {
    expect(applyDart(40, true, seg('D20'), std)).toMatchObject({
      checkout: true,
      remaining: 0,
      scored: 40,
    });
    expect(applyDart(20, true, seg('S20'), std).bust).toBe(true);
    expect(
      applyDart(20, true, seg('S20'), { inRule: 'straight', outRule: 'single' }).checkout,
    ).toBe(true);
    expect(
      applyDart(60, true, seg('T20'), { inRule: 'straight', outRule: 'master' }).checkout,
    ).toBe(true);
    expect(applyDart(25, true, seg('25'), std).bust).toBe(true);
    expect(applyDart(50, true, seg('BULL'), std).checkout).toBe(true);
  });

  it('Double In: Dart zählt erst nach dem Eröffnungsdoppel', () => {
    const rules: DartRules = { inRule: 'double', outRule: 'double' };
    const miss = applyDart(100, false, seg('S20'), rules);
    expect(miss).toMatchObject({
      opened: false,
      remaining: 100,
      scored: 0,
      opening: false,
      bust: false,
    });
    const open = applyDart(100, false, seg('D10'), rules);
    expect(open).toMatchObject({ opened: true, remaining: 80, scored: 20, opening: true });
    const after = applyDart(80, true, seg('T20'), rules);
    expect(after).toMatchObject({ remaining: 20, opening: false });
  });

  it('Eröffnungsdart kann zugleich Checkout sein', () => {
    const r = applyDart(40, false, seg('D20'), { inRule: 'double', outRule: 'double' });
    expect(r).toMatchObject({ checkout: true, opening: true });
  });

  it('Eröffnungsdart, der bustet, meldet opening', () => {
    const r = applyDart(30, false, seg('D20'), { inRule: 'double', outRule: 'double' });
    expect(r).toMatchObject({ bust: true, opening: true, opened: true });
  });
});
