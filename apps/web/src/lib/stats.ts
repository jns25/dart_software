import type { MatchState } from '@willy-pally/engine';

export interface PlayerStats {
  playerId: string;
  /** 3-dart average over the whole match, null before the first dart. */
  average: number | null;
  /** Score of the player's latest finished turn (bust = 0), null if none yet. */
  lastTurn: number | null;
  legsWon: number;
  setsWon: number;
  /** Placement in the current leg once checked out. */
  rank: number | null;
}

/** Display numbers per player, derived from the match state (never stored). */
export function playerStats(state: MatchState): Record<string, PlayerStats> {
  const result: Record<string, PlayerStats> = {};
  for (const player of state.players) {
    let scored = 0;
    let darts = 0;
    let lastTurn: number | null = null;
    for (const turn of state.turns) {
      if (turn.playerId !== player.id || turn.darts.length === 0) continue;
      scored += turn.scored;
      darts += turn.darts.length;
      if (turn.endReason !== null) lastTurn = turn.scored;
    }
    result[player.id] = {
      playerId: player.id,
      average: darts === 0 ? null : (scored / darts) * 3,
      lastTurn,
      legsWon: state.totalLegsWon[player.id] ?? 0,
      setsWon: state.setsWon[player.id] ?? 0,
      rank: state.legPlayers[player.id]?.finishedRank ?? null,
    };
  }
  return result;
}

/**
 * Scores of the last finished turns of one player (a bust counts 0), oldest first.
 * Drives the small form curve in the player list.
 */
export function recentTurnScores(state: MatchState, playerId: string, count = 8): number[] {
  const scores: number[] = [];
  for (const turn of state.turns) {
    if (turn.playerId !== playerId || turn.darts.length === 0 || turn.endReason === null) continue;
    scores.push(turn.endReason === 'bust' ? 0 : turn.scored);
  }
  return scores.slice(-count);
}

/** "54,3" in German notation, "–" when there is no value. */
export function formatAverage(value: number | null): string {
  if (value === null) return '–';
  return value.toFixed(1).replace('.', ',');
}
