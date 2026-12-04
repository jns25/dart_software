import { describe, expect, it } from 'vitest';
import {
  ALL_SEGMENTS,
  BOARD_RADII,
  double,
  segmentAtPoint,
  segmentCenter,
  single,
  triple,
} from '../src';

describe('Scheibengeometrie', () => {
  it('Mitte ist Bull, danach Single Bull', () => {
    expect(segmentAtPoint({ x: 0, y: 0 })).toEqual({ sector: 25, ring: 'DB' });
    expect(segmentAtPoint({ x: 0, y: 10 })).toEqual({ sector: 25, ring: 'SB' });
    expect(segmentAtPoint({ x: -12, y: 0 })).toEqual({ sector: 25, ring: 'SB' });
  });

  it('oben liegt die 20, rechts die 6, unten die 3, links die 11', () => {
    expect(segmentAtPoint({ x: 0, y: 130 })).toEqual(single(20));
    expect(segmentAtPoint({ x: 130, y: 0 })).toEqual(single(6));
    expect(segmentAtPoint({ x: 0, y: -130 })).toEqual(single(3));
    expect(segmentAtPoint({ x: -130, y: 0 })).toEqual(single(11));
  });

  it('erkennt die Ringe', () => {
    expect(segmentAtPoint({ x: 0, y: 50 })).toEqual(single(20)); // inner single
    expect(segmentAtPoint({ x: 0, y: 103 })).toEqual(triple(20));
    expect(segmentAtPoint({ x: 0, y: 130 })).toEqual(single(20)); // outer single
    expect(segmentAtPoint({ x: 0, y: 166 })).toEqual(double(20));
    expect(segmentAtPoint({ x: 0, y: 175 })).toEqual({ sector: 0, ring: 'MISS' });
  });

  it('die Sektorgrenze liegt bei ±9°, die 1 folgt im Uhrzeigersinn auf die 20', () => {
    const r = 130;
    const at = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      return segmentAtPoint({ x: r * Math.sin(rad), y: r * Math.cos(rad) });
    };
    expect(at(8)).toEqual(single(20));
    expect(at(10)).toEqual(single(1));
    expect(at(-8)).toEqual(single(20));
    expect(at(-10)).toEqual(single(5));
    expect(at(18)).toEqual(single(1));
    expect(at(180)).toEqual(single(3));
  });

  it('die Radien sind aufsteigend', () => {
    const values = Object.values(BOARD_RADII);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it('segmentCenter liegt in jedem der 63 Segmente', () => {
    for (const s of ALL_SEGMENTS) {
      expect(segmentAtPoint(segmentCenter(s)), `${s.ring}${s.sector}`).toEqual(s);
    }
  });
});
