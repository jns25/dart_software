import { describe, expect, it } from 'vitest';
import {
  ALL_SEGMENTS,
  BOARD_SECTOR_ORDER,
  BULL,
  MISS,
  SCORING_SEGMENTS,
  SINGLE_BULL,
  double,
  isBull,
  isDouble,
  isTriple,
  isValidSegment,
  parseSegment,
  segmentLabel,
  segmentPoints,
  segmentSchema,
  segmentsEqual,
  single,
  triple,
} from '../src';

describe('segment', () => {
  it('berechnet Punkte für alle Ringe', () => {
    expect(segmentPoints(single(20))).toBe(20);
    expect(segmentPoints(double(20))).toBe(40);
    expect(segmentPoints(triple(20))).toBe(60);
    expect(segmentPoints(SINGLE_BULL)).toBe(25);
    expect(segmentPoints(BULL)).toBe(50);
    expect(segmentPoints(MISS)).toBe(0);
  });

  it('erkennt Double, Triple und Bull', () => {
    expect(isDouble(double(1))).toBe(true);
    expect(isDouble(BULL)).toBe(true);
    expect(isDouble(single(1))).toBe(false);
    expect(isDouble(SINGLE_BULL)).toBe(false);
    expect(isTriple(triple(3))).toBe(true);
    expect(isTriple(double(3))).toBe(false);
    expect(isBull(BULL)).toBe(true);
    expect(isBull(SINGLE_BULL)).toBe(true);
    expect(isBull(single(20))).toBe(false);
  });

  it('hat 62 Treffer-Segmente und 63 Ergebnisse mit Miss', () => {
    expect(SCORING_SEGMENTS).toHaveLength(62);
    expect(ALL_SEGMENTS).toHaveLength(63);
    expect(new Set(SCORING_SEGMENTS.map(segmentLabel)).size).toBe(62);
    expect(SCORING_SEGMENTS.every(isValidSegment)).toBe(true);
  });

  it('kennt die Scheibenreihenfolge', () => {
    expect(BOARD_SECTOR_ORDER).toHaveLength(20);
    expect(new Set(BOARD_SECTOR_ORDER).size).toBe(20);
    expect(BOARD_SECTOR_ORDER[0]).toBe(20);
  });

  it('erzeugt Labels und liest sie wieder', () => {
    for (const s of ALL_SEGMENTS) {
      const label = segmentLabel(s);
      expect(parseSegment(label)).toEqual(s);
    }
    expect(segmentLabel(single(5))).toBe('S5');
    expect(segmentLabel(double(8))).toBe('D8');
    expect(segmentLabel(triple(20))).toBe('T20');
    expect(segmentLabel(SINGLE_BULL)).toBe('25');
    expect(segmentLabel(BULL)).toBe('BULL');
    expect(segmentLabel(MISS)).toBe('MISS');
  });

  it('akzeptiert Aliase und lehnt Unsinn ab', () => {
    expect(parseSegment(' t20 ')).toEqual(triple(20));
    expect(parseSegment('sb')).toEqual(SINGLE_BULL);
    expect(parseSegment('db')).toEqual(BULL);
    expect(parseSegment('50')).toEqual(BULL);
    expect(parseSegment('m')).toEqual(MISS);
    expect(parseSegment('0')).toEqual(MISS);
    expect(parseSegment('T21')).toBeNull();
    expect(parseSegment('S0')).toBeNull();
    expect(parseSegment('foo')).toBeNull();
  });

  it('prüft die Gültigkeit', () => {
    expect(isValidSegment({ sector: 21, ring: 'S' })).toBe(false);
    expect(isValidSegment({ sector: 0, ring: 'T' })).toBe(false);
    expect(isValidSegment({ sector: 24, ring: 'SB' })).toBe(false);
    expect(isValidSegment({ sector: 25, ring: 'DB' })).toBe(true);
    expect(isValidSegment({ sector: 1, ring: 'MISS' })).toBe(false);
    expect(segmentSchema.safeParse({ sector: 20, ring: 'T' }).success).toBe(true);
    expect(segmentSchema.safeParse({ sector: 21, ring: 'T' }).success).toBe(false);
    expect(segmentSchema.safeParse({ sector: 5, ring: 'X' }).success).toBe(false);
  });

  it('vergleicht Segmente', () => {
    expect(segmentsEqual(triple(20), triple(20))).toBe(true);
    expect(segmentsEqual(triple(20), double(20))).toBe(false);
    expect(segmentsEqual(triple(20), triple(19))).toBe(false);
  });
});
