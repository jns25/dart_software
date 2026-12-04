import { parseSegment, reduce, undoTarget } from '../src';
import type {
  DartSource,
  GameEvent,
  GameEventBody,
  MatchState,
  PlayerInfo,
  TurnRecord,
  X01ConfigInput,
} from '../src';
import { x01ConfigSchema } from '../src';

export function seg(label: string) {
  const s = parseSegment(label);
  if (!s) throw new Error(`Unbekanntes Segment ${label}`);
  return s;
}

/** Test helper: builds an event log step by step and reduces it on demand. */
export class Match {
  readonly events: GameEvent[] = [];
  private seq = 0;

  constructor(players: number | PlayerInfo[], config: X01ConfigInput = {}) {
    const list: PlayerInfo[] =
      typeof players === 'number'
        ? Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}` }))
        : players;
    this.add({ type: 'MatchCreated', config: x01ConfigSchema.parse(config), players: list });
  }

  add(body: GameEventBody): number {
    this.seq += 1;
    this.events.push({ ...body, seq: this.seq } as GameEvent);
    return this.seq;
  }

  /** Throws a dart; returns its id (= seq). */
  dart(label: string, source: DartSource = 'simulator'): number {
    return this.add({ type: 'DartThrown', segment: seg(label), source });
  }

  darts(...labels: string[]): number[] {
    return labels.map((l) => this.dart(l));
  }

  clear(): number {
    return this.add({ type: 'BoardCleared' });
  }

  next(reason: 'manual' | 'timeout' = 'manual'): number {
    return this.add({ type: 'TurnEnded', reason });
  }

  /** Throws the given darts and empties the board. */
  turn(...labels: string[]): number[] {
    const ids = this.darts(...labels);
    this.clear();
    return ids;
  }

  correct(dartId: number, label: string): number {
    return this.add({ type: 'DartCorrected', dartId, segment: seg(label) });
  }

  remove(dartId: number): number {
    return this.add({ type: 'DartRemoved', dartId });
  }

  insert(label: string, afterSeq: number | null): number {
    return this.add({ type: 'DartAdded', segment: seg(label), source: 'manual', afterSeq });
  }

  undo(targetSeq: number): number {
    return this.add({ type: 'Undo', targetSeq });
  }

  /** Undoes the latest effective event. */
  undoLast(): number {
    const target = undoTarget(this.events);
    if (target === null) throw new Error('Nichts rückgängig zu machen');
    return this.undo(target);
  }

  abort(): number {
    return this.add({ type: 'MatchAborted' });
  }

  get state(): MatchState {
    return reduce(this.events);
  }

  get lastTurn(): TurnRecord {
    const turns = this.state.turns;
    return turns[turns.length - 1] as TurnRecord;
  }
}

/** Plays one leg to its end: the winner checks out with D20 (start score 40). */
export function winLeg(m: Match, winnerId: string): void {
  while (m.state.activePlayerId !== winnerId) m.next();
  m.dart('D20');
  m.clear();
}

export function labels(turn: TurnRecord): string[] {
  return turn.darts.map((d) => {
    const s = d.segment;
    return s.ring === 'SB'
      ? '25'
      : s.ring === 'DB'
        ? 'BULL'
        : s.ring === 'MISS'
          ? 'MISS'
          : `${s.ring}${s.sector}`;
  });
}
