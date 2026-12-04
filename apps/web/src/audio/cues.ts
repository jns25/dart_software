import type { DartRecord, MatchState } from '@willy-pally/engine';
import type { SoundEvent } from './events';

export interface Cue {
  event: SoundEvent;
  /** Wait this long after the update arrived, so effects layer instead of piling up. */
  delayMs: number;
}

/** What was already handled; kept between updates so only new things make a sound. */
export interface CueTracker {
  matchId: string;
  eventCount: number;
  maxDartId: number;
  turnCount: number;
}

export interface MatchSnapshot {
  id: string;
  eventCount: number;
  state: MatchState;
}

const DART_GAP_MS = 120;
const SCORE_DELAY_MS = 220;
const FINISH_DELAY_MS = 260;
const RESULT_DELAY_MS = 900;

function allDarts(state: MatchState): DartRecord[] {
  return state.turns.flatMap((turn) => [...turn.darts, ...turn.extraDarts]);
}

function trackerOf(match: MatchSnapshot): CueTracker {
  return {
    matchId: match.id,
    eventCount: match.eventCount,
    maxDartId: allDarts(match.state).reduce((max, dart) => Math.max(max, dart.id), 0),
    turnCount: match.state.turns.length,
  };
}

function hitEvent(dart: DartRecord): SoundEvent {
  switch (dart.segment.ring) {
    case 'D':
      return 'hitDouble';
    case 'T':
      return 'hitTriple';
    case 'SB':
      return 'hitOuterBull';
    case 'DB':
      return 'hitBull';
    case 'MISS':
      return 'miss';
    default:
      return 'hitSingle';
  }
}

/**
 * Works out which sounds a new match state deserves, given what was handled before. The first state
 * of a match (page load, reload, new game) is silent, and so are Undo and corrections: only darts
 * with a higher id than ever seen and rule results with a newer event number count.
 */
export function nextCues(
  previous: CueTracker | null,
  match: MatchSnapshot,
): { cues: Cue[]; tracker: CueTracker } {
  const tracker = trackerOf(match);
  if (!previous || previous.matchId !== match.id) return { cues: [], tracker };
  // An undo can lower the numbers; never let the tracker move backwards, or re-thrown darts repeat.
  const merged: CueTracker = {
    ...tracker,
    maxDartId: Math.max(previous.maxDartId, tracker.maxDartId),
  };
  const { state } = match;
  const cues: Cue[] = [];

  const fresh = allDarts(state)
    .filter((dart) => dart.id > previous.maxDartId)
    .sort((a, b) => a.id - b.id);
  fresh.forEach((dart, index) =>
    cues.push({ event: hitEvent(dart), delayMs: index * DART_GAP_MS }),
  );
  const afterDarts = fresh.length * DART_GAP_MS;

  const news = state.derived.filter((d) => d.atSeq > previous.eventCount);
  let result: Cue | null = null;
  for (const derived of news) {
    if (derived.type === 'TurnEnded') {
      const turn = state.turns[derived.turnIndex];
      if (!turn || derived.reason === 'checkout') continue;
      if (derived.reason === 'bust') {
        cues.push({ event: 'bust', delayMs: afterDarts });
      } else if (turn.scored >= 180) {
        cues.push({ event: 'oneEighty', delayMs: afterDarts + SCORE_DELAY_MS });
        // Three triple 20s earn an extra roar of the crowd (and confetti, see SoundPlayer).
        cues.push({ event: 'oneEightyCheer', delayMs: afterDarts + SCORE_DELAY_MS + 120 });
      } else if (turn.scored >= 140) {
        cues.push({ event: 'ton40', delayMs: afterDarts + SCORE_DELAY_MS });
      } else if (turn.scored >= 100) {
        cues.push({ event: 'ton', delayMs: afterDarts + SCORE_DELAY_MS });
      }
    } else if (derived.type === 'PlayerFinished') {
      cues.push({ event: 'checkout', delayMs: afterDarts + FINISH_DELAY_MS });
    } else if (derived.type === 'LegWon' && result?.event !== 'matchWon') {
      result = { event: 'legWon', delayMs: afterDarts + RESULT_DELAY_MS };
    } else if (derived.type === 'MatchEnded') {
      result = { event: 'matchWon', delayMs: afterDarts + RESULT_DELAY_MS };
    }
  }
  if (result) cues.push(result);

  // A new turn opened (takeout or "next player"): tell the room whose turn it is.
  if (!result && state.turns.length > previous.turnCount && state.phase !== 'finished') {
    cues.push({ event: 'nextPlayer', delayMs: 0 });
  }
  return { cues, tracker: merged };
}
