import { zahlZuWort } from '@willy-pally/engine';
import type { DartRecord, Segment } from '@willy-pally/engine';
import type { SpeechSettings } from '../lib/speech-settings';
import type { CueTracker, MatchSnapshot } from './cues';

export interface AnnounceContext {
  /** How to pronounce each player's name, by player id. */
  names: ReadonlyMap<string, string>;
  speech: SpeechSettings;
}

const WORDS = (n: number): string => (n === 0 ? 'null' : zahlZuWort(n));

/** What the announcer says for one dart ("Triple zwanzig"). */
export function dartSpoken(segment: Segment): string {
  switch (segment.ring) {
    case 'S':
      return `Single ${WORDS(segment.sector)}`;
    case 'D':
      return `Double ${WORDS(segment.sector)}`;
    case 'T':
      return `Triple ${WORDS(segment.sector)}`;
    case 'SB':
      return 'Fünfundzwanzig';
    case 'DB':
      return 'Bull';
    case 'MISS':
      return 'Daneben';
  }
}

/** Fills `{name}`, `{rest}` and `{punkte}` into a template. Unknown placeholders stay as they are. */
export function fillTemplate(
  template: string,
  values: { name?: string; rest?: number; punkte?: number },
): string {
  return template.replace(/\{(name|rest|punkte)\}/g, (match, key: 'name' | 'rest' | 'punkte') => {
    const value = values[key];
    if (value === undefined) return match;
    return typeof value === 'number' ? WORDS(value) : value;
  });
}

/** The score of a turn as spoken: "Hundertachtzig!" for big ones, a plain full stop otherwise. */
function scoreLine(scored: number): string {
  return `${WORDS(scored).replace(/^./, (c) => c.toUpperCase())}${scored >= 100 ? '!' : '.'}`;
}

/**
 * The sentences the announcer should say for a new match state (PLAN.md §3.9), in order. Follows the
 * same rules as the sound cues: nothing for the first state of a match, for Undo or for corrections.
 */
export function nextAnnouncements(
  previous: CueTracker | null,
  match: MatchSnapshot,
  context: AnnounceContext,
): string[] {
  if (!context.speech.enabled) return [];
  const { say, templates } = context.speech;
  const { state } = match;
  const lines: string[] = [];
  const nameOf = (id: string): string =>
    context.names.get(id) ?? state.players.find((p) => p.id === id)?.name ?? id;
  const restOf = (id: string): number => state.legPlayers[id]?.remaining ?? state.config.startScore;
  const callUp = (id: string): string =>
    fillTemplate(templates.rest, { name: nameOf(id), rest: restOf(id) });

  // A match that was just created: the first player is called up. Any other first state (page
  // load, reload, another match) stays silent, so a refresh never repeats old announcements.
  if (!previous || previous.matchId !== match.id) {
    return match.eventCount === 1 && say.rest && state.phase === 'throwing'
      ? [callUp(state.activePlayerId)]
      : [];
  }

  if (say.darts) {
    const fresh: DartRecord[] = state.turns
      .flatMap((turn) => [...turn.darts, ...turn.extraDarts])
      .filter((dart) => dart.id > previous.maxDartId)
      .sort((a, b) => a.id - b.id);
    for (const dart of fresh) lines.push(dartSpoken(dart.segment));
  }

  const news = state.derived.filter((d) => d.atSeq > previous.eventCount);
  let setWon = false;
  let legWon = false;
  let matchEnded = false;
  let winnerId = '';
  for (const derived of news) {
    if (derived.type === 'TurnEnded') {
      const turn = state.turns[derived.turnIndex];
      if (!turn || derived.reason === 'checkout') continue;
      // The turn is over: only what was thrown, nothing about what is still needed.
      if (derived.reason === 'bust') {
        if (say.bust) lines.push(fillTemplate(templates.bust, { name: nameOf(turn.playerId) }));
      } else if (say.score) {
        lines.push(scoreLine(turn.scored));
      }
    } else if (derived.type === 'LegWon') {
      legWon = true;
      winnerId = derived.playerId;
    } else if (derived.type === 'SetWon') {
      setWon = true;
      winnerId = derived.playerId;
    } else if (derived.type === 'MatchEnded') {
      matchEnded = true;
      winnerId = derived.winnerId;
    }
  }

  const resultTemplate = matchEnded
    ? templates.matchWon
    : setWon
      ? templates.setWon
      : legWon
        ? templates.legWon
        : null;
  if (resultTemplate && say.result) {
    lines.push(fillTemplate(resultTemplate, { name: nameOf(winnerId) }));
  }

  const opened = state.turns.length > previous.turnCount;
  // Someone's turn begins: their name and what they still need in total.
  if (!resultTemplate && opened && state.phase !== 'finished' && say.rest) {
    lines.push(callUp(state.activePlayerId));
  }
  return lines;
}
