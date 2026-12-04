import type { InRule, OutRule } from './config';
import { applyDart } from './rules';
import { SCORING_SEGMENTS, isBull, isDouble, segmentLabel, segmentPoints } from './segment';
import type { Segment } from './segment';

/**
 * Preferred finishing doubles by sector, best first (PLAN.md §3.5).
 * The double bull is ranked after all numbered doubles.
 */
export const DEFAULT_DOUBLE_PREFERENCE: readonly number[] = [
  20, 16, 8, 18, 12, 10, 4, 14, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1,
];

export interface CheckoutQuery {
  remaining: number;
  /** Darts still available in this turn (1–3). */
  dartsLeft: number;
  outRule: OutRule;
  /** Only relevant when `opened` is false. */
  inRule?: InRule;
  /** Player already opened the leg (always true for Straight In). Default true. */
  opened?: boolean;
  preferredDoubles?: readonly number[];
}

const MAX_DARTS = 3;
const MAX_SEGMENT_POINTS = 60;

type Sequence = readonly Segment[];

/** Segments able to finish a leg, grouped by their point value (for opened players). */
const finishersCache = new Map<OutRule, Map<number, Segment[]>>();
function finishers(outRule: OutRule): Map<number, Segment[]> {
  let map = finishersCache.get(outRule);
  if (!map) {
    map = new Map();
    for (const seg of SCORING_SEGMENTS) {
      const r = applyDart(segmentPoints(seg), true, seg, { inRule: 'straight', outRule });
      if (r.checkout) {
        const pts = segmentPoints(seg);
        const list = map.get(pts) ?? [];
        list.push(seg);
        map.set(pts, list);
      }
    }
    finishersCache.set(outRule, map);
  }
  return map;
}

/** All finishing sequences with exactly `k` darts (the last dart finishes). */
function searchExact(
  remaining: number,
  opened: boolean,
  k: number,
  inRule: InRule,
  outRule: OutRule,
  prefix: Segment[],
  out: Sequence[],
): void {
  if (k === 1 && opened) {
    for (const seg of finishers(outRule).get(remaining) ?? []) out.push([...prefix, seg]);
    return;
  }
  for (const seg of SCORING_SEGMENTS) {
    const r = applyDart(remaining, opened, seg, { inRule, outRule });
    if (r.bust) continue;
    if (!opened && !r.opening) continue; // a dart that does not open the leg is no use here
    if (r.checkout) {
      if (k === 1) out.push([...prefix, seg]);
      continue;
    }
    if (k > 1) {
      prefix.push(seg);
      searchExact(r.remaining, r.opened, k - 1, inRule, outRule, prefix, out);
      prefix.pop();
    }
  }
}

type RankKey = readonly number[];

function rankKey(seq: Sequence, prefs: readonly number[], outRule: OutRule): RankKey {
  const last = seq[seq.length - 1] as Segment;
  const setup = seq.slice(0, -1);
  const bullInSetup = setup.filter(isBull).length;
  // A double as setup dart (e.g. D1 before D20) is a wasted segment: prefer singles and triples.
  const doublesInSetup = setup.filter((s) => isDouble(s) && !isBull(s)).length;
  let finishPref: number;
  if (outRule === 'single') {
    // Single Out: the safest finish is a plain single, then the rest.
    finishPref = last.ring === 'S' ? 0 : last.ring === 'SB' ? 1 : 2;
  } else if (last.ring === 'D') {
    const idx = prefs.indexOf(last.sector);
    finishPref = idx === -1 ? prefs.length - 1 + last.sector : idx;
  } else if (last.ring === 'DB') {
    finishPref = 1000;
  } else {
    finishPref = 2000; // triple finish (Master Out)
  }
  // Setup darts on big segments first: negate points so smaller key = higher segment.
  return [
    seq.length,
    bullInSetup,
    doublesInSetup,
    finishPref,
    ...setup.map((s) => -segmentPoints(s)),
  ];
}

function compareKeys(a: RankKey, b: RankKey): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] as number) - (b[i] as number);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function pickBest(
  candidates: readonly Sequence[],
  prefs: readonly number[],
  outRule: OutRule,
): Sequence {
  let best = candidates[0] as Sequence;
  let bestKey = rankKey(best, prefs, outRule);
  let bestLabel = best.map(segmentLabel).join(' ');
  for (const cand of candidates.slice(1)) {
    const key = rankKey(cand, prefs, outRule);
    const diff = compareKeys(key, bestKey);
    const label = cand.map(segmentLabel).join(' ');
    // Deterministic tie-break on the label so results never depend on enumeration order.
    if (diff < 0 || (diff === 0 && label < bestLabel)) {
      best = cand;
      bestKey = key;
      bestLabel = label;
    }
  }
  return best;
}

const memo = new Map<string, Segment[] | null>();

/**
 * Best finish for `remaining` with at most `dartsLeft` darts, or null if none exists.
 * Ranking: fewest darts → no bull as setup dart → preferred finishing double → big setup segments.
 * The last dart always satisfies the out rule; intermediate darts never bust.
 */
export function findCheckout(query: CheckoutQuery): Segment[] | null {
  const { remaining, outRule } = query;
  const dartsLeft = Math.min(MAX_DARTS, Math.floor(query.dartsLeft));
  const opened = query.opened ?? true;
  const inRule = query.inRule ?? 'straight';
  const prefs = query.preferredDoubles ?? DEFAULT_DOUBLE_PREFERENCE;
  if (!Number.isInteger(remaining) || remaining < 1 || dartsLeft < 1) return null;
  // Even three triples (single out) cannot exceed 180; cheap early exit for e.g. 501.
  if (remaining > dartsLeft * MAX_SEGMENT_POINTS) return null;

  const cacheable = opened || inRule === 'straight';
  const key = `${outRule}|${prefs.join(',')}|${remaining}|${dartsLeft}`;
  if (cacheable && memo.has(key)) {
    const cached = memo.get(key) as Segment[] | null;
    return cached ? [...cached] : null;
  }

  let result: Segment[] | null = null;
  for (let k = 1; k <= dartsLeft; k++) {
    const found: Sequence[] = [];
    searchExact(remaining, opened || inRule === 'straight', k, inRule, outRule, [], found);
    if (found.length > 0) {
      result = [...pickBest(found, prefs, outRule)];
      break;
    }
  }
  if (cacheable) memo.set(key, result ? [...result] : null);
  return result;
}

export interface SetupSuggestion {
  /** Dart to throw now. */
  segment: Segment;
  /** Remaining score after it. */
  leave: number;
  /** The best finish from that leave (three darts available in the next turn). */
  checkout: Segment[];
}

/**
 * When no finish is possible with the darts left, suggests the dart that leaves the best finish
 * for the next turn, e.g. "T20 → rest 32 (D16)". The leave is ranked like a checkout: fewest darts,
 * then the preferred double. Null if no dart leaves a finishable score (or the leg is not yet opened).
 */
export function suggestSetup(query: CheckoutQuery): SetupSuggestion | null {
  const opened = query.opened ?? true;
  const inRule = query.inRule ?? 'straight';
  const prefs = query.preferredDoubles ?? DEFAULT_DOUBLE_PREFERENCE;
  if (!opened && inRule !== 'straight') return null; // an opening dart changes nothing about the leave
  if (query.dartsLeft < 1 || findCheckout(query)) return null;

  let best: { suggestion: SetupSuggestion; key: RankKey } | null = null;
  for (const seg of SCORING_SEGMENTS) {
    const r = applyDart(query.remaining, true, seg, { inRule: 'straight', outRule: query.outRule });
    if (r.bust || r.checkout) continue;
    const rest = findCheckout({
      remaining: r.remaining,
      dartsLeft: MAX_DARTS,
      outRule: query.outRule,
      preferredDoubles: prefs,
    });
    if (!rest) continue;
    const key = [...rankKey(rest, prefs, query.outRule), isBull(seg) ? 1 : 0, -segmentPoints(seg)];
    if (!best || compareKeys(key, best.key) < 0) {
      best = { suggestion: { segment: seg, leave: r.remaining, checkout: rest }, key };
    }
  }
  return best ? best.suggestion : null;
}
