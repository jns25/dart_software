import type { Database } from 'better-sqlite3';

export const STATS_RANGES = ['all', '30d', '7d', 'today'] as const;
export type StatsRange = (typeof STATS_RANGES)[number];

/** One counted dart of a player with what is needed to rate it (rows of the `darts` projection). */
export interface StatsDart {
  matchId: string;
  matchStartedAt: string;
  setNo: number;
  legNo: number;
  turnNo: number;
  roundNo: number;
  dartNo: number;
  sector: number;
  ring: string;
  scored: number;
  remainingBefore: number;
  bust: boolean;
  checkout: boolean;
}

export interface StatsMatchResult {
  matchId: string;
  finalRank: number | null;
  finished: boolean;
}

export interface PlayerStatsReport {
  playerId: string;
  range: StatsRange;
  includeSimulator: boolean;
  matches: number;
  wins: number;
  legsWon: number;
  darts: number;
  /** 3-dart average over all counted darts. */
  average: number | null;
  /** 3-dart average of the first three turns of every leg. */
  firstNine: number | null;
  highestTurn: number;
  /** Largest score checked out in one turn. */
  highestFinish: number;
  count100: number;
  count140: number;
  count180: number;
  /** Darts thrown at a double finish (rest 2–40 even, or 50) and how many of them finished. */
  doubleAttempts: number;
  doubleHits: number;
  doubleRate: number | null;
  /** Average per match, oldest first (the latest 30 matches). */
  trend: { matchId: string; startedAt: string; average: number }[];
  /** Hits per field, keyed "sector:ring" (e.g. "20:T", "25:DB"). */
  heat: Record<string, number>;
  misses: number;
}

const TREND_LENGTH = 30;

interface Turn {
  matchId: string;
  startedAt: string;
  legKey: string;
  roundNo: number;
  startRemaining: number;
  darts: StatsDart[];
}

function isDoubleTarget(remaining: number): boolean {
  return remaining === 50 || (remaining >= 2 && remaining <= 40 && remaining % 2 === 0);
}

/** The numbers of one player from their counted darts. Pure, so it is tested without a database. */
export function computeStats(
  base: Pick<PlayerStatsReport, 'playerId' | 'range' | 'includeSimulator'>,
  darts: StatsDart[],
  results: StatsMatchResult[],
): PlayerStatsReport {
  const ordered = [...darts].sort(
    (a, b) =>
      a.matchStartedAt.localeCompare(b.matchStartedAt) ||
      a.matchId.localeCompare(b.matchId) ||
      a.turnNo - b.turnNo ||
      a.dartNo - b.dartNo,
  );

  const turns = new Map<string, Turn>();
  for (const dart of ordered) {
    const key = `${dart.matchId}|${dart.turnNo}`;
    let turn = turns.get(key);
    if (!turn) {
      turn = {
        matchId: dart.matchId,
        startedAt: dart.matchStartedAt,
        legKey: `${dart.matchId}|${dart.setNo}|${dart.legNo}`,
        roundNo: dart.roundNo,
        startRemaining: dart.remainingBefore,
        darts: [],
      };
      turns.set(key, turn);
    }
    turn.darts.push(dart);
  }

  const heat: Record<string, number> = {};
  let misses = 0;
  let doubleAttempts = 0;
  let doubleHits = 0;
  for (const dart of ordered) {
    if (dart.ring === 'MISS') misses += 1;
    else {
      const key = `${dart.sector}:${dart.ring}`;
      heat[key] = (heat[key] ?? 0) + 1;
    }
    if (isDoubleTarget(dart.remainingBefore)) {
      doubleAttempts += 1;
      if (dart.checkout) doubleHits += 1;
    }
  }

  let totalScore = 0;
  let firstNineScore = 0;
  let firstNineDarts = 0;
  let highestTurn = 0;
  let highestFinish = 0;
  let count100 = 0;
  let count140 = 0;
  let count180 = 0;
  const legsWon = new Set<string>();
  const perMatch = new Map<string, { startedAt: string; score: number; darts: number }>();

  for (const turn of turns.values()) {
    // A bust turn scores nothing, however many points its first darts would have been.
    const bust = turn.darts.some((d) => d.bust);
    const score = bust ? 0 : turn.darts.reduce((sum, d) => sum + d.scored, 0);
    totalScore += score;
    if (turn.roundNo <= 3) {
      firstNineScore += score;
      firstNineDarts += turn.darts.length;
    }
    highestTurn = Math.max(highestTurn, score);
    if (score >= 100) count100 += 1;
    if (score >= 140) count140 += 1;
    if (score === 180) count180 += 1;
    if (turn.darts.some((d) => d.checkout)) {
      legsWon.add(turn.legKey);
      highestFinish = Math.max(highestFinish, turn.startRemaining);
    }
    const entry = perMatch.get(turn.matchId) ?? { startedAt: turn.startedAt, score: 0, darts: 0 };
    entry.score += score;
    entry.darts += turn.darts.length;
    perMatch.set(turn.matchId, entry);
  }

  const matchIds = new Set(darts.map((d) => d.matchId));
  const wins = results.filter(
    (r) => matchIds.has(r.matchId) && r.finished && r.finalRank === 1,
  ).length;

  const trend = [...perMatch.entries()]
    .map(([matchId, m]) => ({
      matchId,
      startedAt: m.startedAt,
      average: (m.score / m.darts) * 3,
    }))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .slice(-TREND_LENGTH);

  return {
    ...base,
    matches: matchIds.size,
    wins,
    legsWon: legsWon.size,
    darts: ordered.length,
    average: ordered.length === 0 ? null : (totalScore / ordered.length) * 3,
    firstNine: firstNineDarts === 0 ? null : (firstNineScore / firstNineDarts) * 3,
    highestTurn,
    highestFinish,
    count100,
    count140,
    count180,
    doubleAttempts,
    doubleHits,
    doubleRate: doubleAttempts === 0 ? null : doubleHits / doubleAttempts,
    trend,
    heat,
    misses,
  };
}

/** Start of the range as an ISO time, null for "all". Local midnight for "today". */
export function rangeStart(range: StatsRange, now: Date): string | null {
  if (range === 'all') return null;
  if (range === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  const days = range === '30d' ? 30 : 7;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export interface StatsQuery {
  range: StatsRange;
  includeSimulator: boolean;
  now?: Date;
}

/** Reads the darts of one player from the projection (`darts` table) and rates them. */
export function playerStats(db: Database, playerId: string, query: StatsQuery): PlayerStatsReport {
  const from = rangeStart(query.range, query.now ?? new Date());
  const rows = db
    .prepare(
      `SELECT d.match_id, m.started_at, d.set_no, d.leg_no, d.turn_no, d.round_no, d.dart_no,
              d.sector, d.ring, d.scored, d.remaining_before, d.bust, d.checkout
         FROM darts d JOIN matches m ON m.id = d.match_id
        WHERE d.player_id = ? AND d.counted = 1
          AND (? IS NULL OR m.started_at >= ?)
          AND (? = 1 OR d.source <> 'simulator')`,
    )
    .all(playerId, from, from, query.includeSimulator ? 1 : 0) as {
    match_id: string;
    started_at: string;
    set_no: number;
    leg_no: number;
    turn_no: number;
    round_no: number;
    dart_no: number;
    sector: number;
    ring: string;
    scored: number;
    remaining_before: number;
    bust: number;
    checkout: number;
  }[];
  const darts: StatsDart[] = rows.map((r) => ({
    matchId: r.match_id,
    matchStartedAt: r.started_at,
    setNo: r.set_no,
    legNo: r.leg_no,
    turnNo: r.turn_no,
    roundNo: r.round_no,
    dartNo: r.dart_no,
    sector: r.sector,
    ring: r.ring,
    scored: r.scored,
    remainingBefore: r.remaining_before,
    bust: r.bust === 1,
    checkout: r.checkout === 1,
  }));
  const results = (
    db
      .prepare(
        `SELECT mp.match_id, mp.final_rank, m.status
           FROM match_players mp JOIN matches m ON m.id = mp.match_id
          WHERE mp.player_id = ?`,
      )
      .all(playerId) as { match_id: string; final_rank: number | null; status: string }[]
  ).map((r) => ({
    matchId: r.match_id,
    finalRank: r.final_rank,
    finished: r.status === 'finished',
  }));
  return computeStats(
    { playerId, range: query.range, includeSimulator: query.includeSimulator },
    darts,
    results,
  );
}
