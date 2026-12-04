import { z } from 'zod';

/**
 * Ring types.
 * S/D/T = single/double/triple of a sector 1–20, SB = single bull (25), DB = double bull (50),
 * MISS = no scoring segment.
 */
export const RINGS = ['S', 'D', 'T', 'SB', 'DB', 'MISS'] as const;
export type Ring = (typeof RINGS)[number];

export interface Segment {
  /** 1–20 for S/D/T, 25 for SB/DB, 0 for MISS. */
  readonly sector: number;
  readonly ring: Ring;
}

/** Sector order on the board, clockwise starting at the top. */
export const BOARD_SECTOR_ORDER = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

export function isValidSegment(s: Segment): boolean {
  switch (s.ring) {
    case 'S':
    case 'D':
    case 'T':
      return Number.isInteger(s.sector) && s.sector >= 1 && s.sector <= 20;
    case 'SB':
    case 'DB':
      return s.sector === 25;
    case 'MISS':
      return s.sector === 0;
  }
}

export const segmentSchema = z
  .object({
    sector: z.number().int().min(0).max(25),
    ring: z.enum(RINGS),
  })
  .refine(isValidSegment, { message: 'Ungültiges Segment' });

export function single(sector: number): Segment {
  return { sector, ring: 'S' };
}
export function double(sector: number): Segment {
  return { sector, ring: 'D' };
}
export function triple(sector: number): Segment {
  return { sector, ring: 'T' };
}
export const SINGLE_BULL: Segment = { sector: 25, ring: 'SB' };
export const BULL: Segment = { sector: 25, ring: 'DB' };
export const MISS: Segment = { sector: 0, ring: 'MISS' };

/** Face value of a segment in points. */
export function segmentPoints(s: Segment): number {
  switch (s.ring) {
    case 'S':
      return s.sector;
    case 'D':
      return s.sector * 2;
    case 'T':
      return s.sector * 3;
    case 'SB':
      return 25;
    case 'DB':
      return 50;
    case 'MISS':
      return 0;
  }
}

/** Double ring or double bull. */
export function isDouble(s: Segment): boolean {
  return s.ring === 'D' || s.ring === 'DB';
}

export function isTriple(s: Segment): boolean {
  return s.ring === 'T';
}

export function isBull(s: Segment): boolean {
  return s.ring === 'SB' || s.ring === 'DB';
}

export function segmentsEqual(a: Segment, b: Segment): boolean {
  return a.ring === b.ring && a.sector === b.sector;
}

/** "S20", "D8", "T20", "25", "BULL", "MISS". */
export function segmentLabel(s: Segment): string {
  switch (s.ring) {
    case 'S':
    case 'D':
    case 'T':
      return `${s.ring}${s.sector}`;
    case 'SB':
      return '25';
    case 'DB':
      return 'BULL';
    case 'MISS':
      return 'MISS';
  }
}

const LABEL_RE = /^([SDT])(\d{1,2})$/;

/** Inverse of {@link segmentLabel}; also accepts a few aliases. Returns null for unknown input. */
export function parseSegment(text: string): Segment | null {
  const t = text.trim().toUpperCase();
  const m = LABEL_RE.exec(t);
  if (m) {
    const seg: Segment = { sector: Number(m[2]), ring: m[1] as Ring };
    return isValidSegment(seg) ? seg : null;
  }
  switch (t) {
    case '25':
    case 'SB':
      return SINGLE_BULL;
    case 'BULL':
    case 'DB':
    case '50':
      return BULL;
    case 'MISS':
    case 'M':
    case '0':
      return MISS;
    default:
      return null;
  }
}

/** All 62 scoring segments (S1–S20, D1–D20, T1–T20, 25, Bull). */
export const SCORING_SEGMENTS: readonly Segment[] = (() => {
  const list: Segment[] = [];
  for (const ring of ['S', 'D', 'T'] as const) {
    for (let sector = 1; sector <= 20; sector++) list.push({ sector, ring });
  }
  list.push(SINGLE_BULL, BULL);
  return list;
})();

/** All 63 possible dart results including a miss. */
export const ALL_SEGMENTS: readonly Segment[] = [...SCORING_SEGMENTS, MISS];
