import type { InRule, OutRule } from './config';
import { isDouble, isTriple, segmentPoints } from './segment';
import type { Segment } from './segment';

/** Can this dart open the leg (Double In / Master In)? */
export function isValidIn(rule: InRule, s: Segment): boolean {
  switch (rule) {
    case 'straight':
      return true;
    case 'double':
      return isDouble(s);
    case 'master':
      return isDouble(s) || isTriple(s);
  }
}

/** Can this dart finish the leg? (Double Out / Master Out; bull counts as a double.) */
export function isValidOut(rule: OutRule, s: Segment): boolean {
  switch (rule) {
    case 'single':
      return true;
    case 'double':
      return isDouble(s);
    case 'master':
      return isDouble(s) || isTriple(s);
  }
}

export interface DartRules {
  inRule: InRule;
  outRule: OutRule;
}

export interface DartResult {
  /** Remaining score after the dart; unchanged for a bust (the caller restores the turn start). */
  remaining: number;
  opened: boolean;
  /** Points deducted by this dart (0 if it did not count or busted). */
  scored: number;
  /** This dart opened the leg (Double/Master In). */
  opening: boolean;
  bust: boolean;
  checkout: boolean;
}

/**
 * Applies a single dart to a player's score. Pure scoring rule, no turn logic.
 * Bust: below zero, 1 left under Double/Master Out, or 0 without a valid finishing dart.
 */
export function applyDart(
  remaining: number,
  opened: boolean,
  segment: Segment,
  rules: DartRules,
): DartResult {
  let isOpen = opened;
  let opening = false;
  if (!isOpen && isValidIn(rules.inRule, segment)) {
    isOpen = true;
    opening = true;
  }
  if (!isOpen) {
    return { remaining, opened: false, scored: 0, opening: false, bust: false, checkout: false };
  }
  const points = segmentPoints(segment);
  const rest = remaining - points;
  const bust: DartResult = {
    remaining,
    opened: isOpen,
    scored: 0,
    opening,
    bust: true,
    checkout: false,
  };
  if (rest < 0) return bust;
  if (rest === 0) {
    if (!isValidOut(rules.outRule, segment)) return bust;
    return { remaining: 0, opened: true, scored: points, opening, bust: false, checkout: true };
  }
  if (rest === 1 && rules.outRule !== 'single') return bust;
  return { remaining: rest, opened: true, scored: points, opening, bust: false, checkout: false };
}
