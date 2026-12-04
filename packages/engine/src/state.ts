import type { PlayerInfo, X01Config } from './config';
import type { DartSource } from './events';
import type { Segment } from './segment';

/**
 * Why a turn ended. three-darts/bust/checkout come from the rules; takeout/manual/timeout mean the
 * turn was cut short by the board being emptied, the "next player" button or the auto-switch.
 */
export type TurnEndReason = 'three-darts' | 'bust' | 'checkout' | 'takeout' | 'manual' | 'timeout';

export interface DartRecord {
  /** `seq` of the DartThrown/DartAdded event. */
  id: number;
  segment: Segment;
  source: DartSource;
  coords?: { x: number; y: number };
  receivedAt?: string;
  /** Segment/source were changed by a DartCorrected event. */
  corrected: boolean;
  originalSegment?: Segment;
  originalSource?: DartSource;
  /** Face value of the segment. */
  points: number;
  /** 1–3 within the turn; extra darts continue with 4, 5, … */
  dartNo: number;
  /** False for extra darts (thrown after the turn already ended): ignored for scoring. */
  counted: boolean;
  /** This dart opened the leg (Double/Master In). */
  opening: boolean;
  remainingBefore: number;
  remainingAfter: number;
  /** Points deducted from the score by this dart (0 before opening, on bust, for extras). */
  scored: number;
  bust: boolean;
  checkout: boolean;
}

export interface TurnRecord {
  /** Index in the match, 0-based. */
  index: number;
  /** Leg number in the match, 1-based. */
  legNo: number;
  setNo: number;
  playerId: string;
  /** Turn number of this player within the leg, 1-based. */
  roundNo: number;
  startRemaining: number;
  startOpened: boolean;
  endRemaining: number;
  /** Points deducted in this turn (0 for a bust). */
  scored: number;
  darts: DartRecord[];
  /** Darts thrown after the turn ended and before the takeout; not scored. */
  extraDarts: DartRecord[];
  endReason: TurnEndReason | null;
  /** The turn was handed over to the next player (or the match ended). */
  closed: boolean;
}

export interface PlayerLegState {
  remaining: number;
  opened: boolean;
  /** Placement in the current leg once checked out, else null. */
  finishedRank: number | null;
  /** Closed turns in the current leg (for the round limit). */
  turnsTaken: number;
}

export interface LegRanking {
  playerId: string;
  rank: number;
  remaining: number;
  /** Actually checked out; false for placements decided by remaining score. */
  finished: boolean;
}

export interface LegResult {
  legNo: number;
  setNo: number;
  winnerId: string;
  reason: 'checkout' | 'round-limit';
  ranking: LegRanking[];
}

export interface MatchRanking {
  playerId: string;
  rank: number;
  setsWon: number;
  legsWon: number;
}

export interface MatchResult {
  winnerId: string;
  ranking: MatchRanking[];
}

/** Facts derived by the rules; `atSeq` is the event that triggered them. Handy for sound cues. */
export type DerivedEvent =
  | { type: 'LegStarted'; atSeq: number; legNo: number; setNo: number; starterId: string }
  | { type: 'TurnEnded'; atSeq: number; playerId: string; turnIndex: number; reason: TurnEndReason }
  | { type: 'PlayerFinished'; atSeq: number; playerId: string; rank: number }
  | {
      type: 'LegWon';
      atSeq: number;
      playerId: string;
      legNo: number;
      reason: 'checkout' | 'round-limit';
    }
  | { type: 'SetWon'; atSeq: number; playerId: string; setNo: number }
  | { type: 'MatchEnded'; atSeq: number; winnerId: string };

export type WarningCode =
  'invalid-undo' | 'duplicate-match-created' | 'unknown-target' | 'extra-dart' | 'event-after-end';

export interface StateWarning {
  seq: number;
  code: WarningCode;
  message: string;
}

/**
 * throwing: the current turn is open and accepts darts.
 * awaiting-takeout: the turn is over (3 darts/bust/checkout); further darts are extras until the
 *   board is emptied or "next player" is pressed.
 */
export type Phase = 'throwing' | 'awaiting-takeout' | 'finished' | 'aborted';

/** Result of `reduce`. Treat as read-only. */
export interface MatchState {
  config: X01Config;
  players: PlayerInfo[];
  phase: Phase;
  legNo: number;
  setNo: number;
  /** Player who started the current leg. */
  starterId: string;
  /** Throwing order of the current leg (starting with the starter). */
  legOrder: string[];
  /** Player whose turn it is (the last active player once the match is over). */
  activePlayerId: string;
  legPlayers: Record<string, PlayerLegState>;
  /** Legs won in the current set (reset after each set when sets are played). */
  legsWon: Record<string, number>;
  totalLegsWon: Record<string, number>;
  setsWon: Record<string, number>;
  /** All turns of the match in order; the last one is the current turn. */
  turns: TurnRecord[];
  /** Current leg is decided and waits for the takeout before the next leg starts. */
  legOver: boolean;
  /** Winner of the current leg once known. */
  legWinnerId: string | null;
  legResults: LegResult[];
  /** Set once the deciding leg/set was won, even if placements are still being played out. */
  matchWinnerId: string | null;
  matchResult: MatchResult | null;
  derived: DerivedEvent[];
  warnings: StateWarning[];
}
