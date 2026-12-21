import type { TurnRecord } from '@willy-pally/engine';

export interface Moment {
  /** What flashes over the playing field. */
  text: string;
  /** 180 and big finishes are gold. */
  tone: 'gold';
}

/** A finish of this many points or more counts as a high finish. */
export const HIGH_FINISH = 100;

/** Points of the darts of a turn (a bust counts nothing). */
function turnPoints(turn: TurnRecord): number {
  if (turn.endReason === 'bust') return 0;
  return turn.darts.reduce((total, dart) => total + dart.scored, 0);
}

/** The short show for the current turn: "180" or a high finish, otherwise nothing. */
export function momentOf(turn: TurnRecord): Moment | null {
  const points = turnPoints(turn);
  if (turn.darts.length === 3 && points === 180) return { text: '180', tone: 'gold' };
  if (turn.endReason === 'checkout' && points >= HIGH_FINISH) {
    return { text: `Highfinish ${points}`, tone: 'gold' };
  }
  return null;
}
