import { BOARD_SECTOR_ORDER } from './segment';
import type { Segment } from './segment';

/**
 * Board geometry in millimetres (tournament dimensions, PLAN.md §3.6).
 * Coordinates: origin = bull centre, x to the right, y upwards. Sector 20 is at the top.
 */
export const BOARD_RADII = {
  doubleBull: 6.35,
  singleBull: 15.9,
  tripleInner: 99,
  tripleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
} as const;

export interface Point {
  x: number;
  y: number;
}

const SECTOR_ANGLE = 18;

/** Segment under a point of the board; anything outside the double ring is a MISS. */
export function segmentAtPoint(point: Point): Segment {
  const r = Math.hypot(point.x, point.y);
  if (r <= BOARD_RADII.doubleBull) return { sector: 25, ring: 'DB' };
  if (r <= BOARD_RADII.singleBull) return { sector: 25, ring: 'SB' };
  if (r > BOARD_RADII.doubleOuter) return { sector: 0, ring: 'MISS' };

  // Degrees clockwise from the top, 0 ≤ deg < 360.
  const deg = ((Math.atan2(point.x, point.y) * 180) / Math.PI + 360) % 360;
  const index = Math.floor(((deg + SECTOR_ANGLE / 2) % 360) / SECTOR_ANGLE);
  const sector = BOARD_SECTOR_ORDER[index] as number;

  if (r >= BOARD_RADII.doubleInner) return { sector, ring: 'D' };
  if (r > BOARD_RADII.tripleOuter) return { sector, ring: 'S' };
  if (r >= BOARD_RADII.tripleInner) return { sector, ring: 'T' };
  return { sector, ring: 'S' };
}

/**
 * A representative point inside a segment (middle of the ring). Singles use the large outer field.
 * A MISS is placed just outside the double ring at the top.
 */
export function segmentCenter(segment: Segment): Point {
  switch (segment.ring) {
    case 'DB':
      return { x: 0, y: 0 };
    case 'SB':
      return { x: 0, y: (BOARD_RADII.doubleBull + BOARD_RADII.singleBull) / 2 };
    case 'MISS':
      return { x: 0, y: BOARD_RADII.doubleOuter + 20 };
    case 'S':
    case 'D':
    case 'T': {
      const index = BOARD_SECTOR_ORDER.indexOf(segment.sector as never);
      const angle = (index * SECTOR_ANGLE * Math.PI) / 180;
      const radius =
        segment.ring === 'D'
          ? (BOARD_RADII.doubleInner + BOARD_RADII.doubleOuter) / 2
          : segment.ring === 'T'
            ? (BOARD_RADII.tripleInner + BOARD_RADII.tripleOuter) / 2
            : (BOARD_RADII.tripleOuter + BOARD_RADII.doubleInner) / 2;
      return { x: radius * Math.sin(angle), y: radius * Math.cos(angle) };
    }
  }
}
