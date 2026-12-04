import { playerInfoSchema, x01ConfigSchema } from './config';
import type { DartSource, GameEvent } from './events';
import { seededIndex } from './prng';
import { applyDart } from './rules';
import type { DartRules } from './rules';
import { segmentPoints } from './segment';
import type { Segment } from './segment';
import type {
  DartRecord,
  LegRanking,
  MatchRanking,
  MatchState,
  PlayerLegState,
  StateWarning,
  TurnEndReason,
  TurnRecord,
  WarningCode,
} from './state';

type MatchCreatedEvent = Extract<GameEvent, { type: 'MatchCreated' }>;

// ---------------------------------------------------------------------------------------------
// Step 1: resolve Undo events
// ---------------------------------------------------------------------------------------------

function warn(list: StateWarning[], seq: number, code: WarningCode, message: string): void {
  list.push({ seq, code, message });
}

/** Returns the events that are still in effect (not voided by Undo); Undo events are dropped. */
function resolveActive(events: readonly GameEvent[], warnings: StateWarning[]): GameEvent[] {
  let last = 0;
  const seen = new Map<number, GameEvent>();
  const voided = new Set<number>();
  for (const ev of events) {
    if (ev.seq <= last) {
      throw new Error(`Event-Log nicht aufsteigend bei seq ${ev.seq}`);
    }
    last = ev.seq;
    if (ev.type === 'Undo') {
      const target = seen.get(ev.targetSeq);
      if (!target || target.type === 'Undo' || target.type === 'MatchCreated') {
        warn(
          warnings,
          ev.seq,
          'invalid-undo',
          `Undo: seq ${ev.targetSeq} kann nicht rückgängig gemacht werden`,
        );
      } else if (voided.has(target.seq)) {
        warn(
          warnings,
          ev.seq,
          'invalid-undo',
          `Undo: seq ${ev.targetSeq} ist bereits rückgängig gemacht`,
        );
      } else {
        voided.add(target.seq);
      }
    }
    seen.set(ev.seq, ev);
  }
  return events.filter((e) => e.type !== 'Undo' && !voided.has(e.seq));
}

/** `seq` of the event an Undo should target to take back the latest thing, or null. */
export function undoTarget(events: readonly GameEvent[]): number | null {
  const active = resolveActive(events, []);
  for (let i = active.length - 1; i >= 0; i--) {
    const ev = active[i] as GameEvent;
    if (ev.type !== 'MatchCreated') return ev.seq;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Step 2: build the throw timeline (apply corrections, insertions, removals)
// ---------------------------------------------------------------------------------------------

interface DartOp {
  kind: 'dart';
  id: number;
  segment: Segment;
  source: DartSource;
  coords?: { x: number; y: number };
  receivedAt?: string;
  corrected: boolean;
  originalSegment?: Segment;
  originalSource?: DartSource;
}
interface ClearOp {
  kind: 'clear';
  id: number;
}
interface AdvanceOp {
  kind: 'advance';
  id: number;
  reason: 'manual' | 'timeout';
}
interface AbortOp {
  kind: 'abort';
  id: number;
}
type Op = DartOp | ClearOp | AdvanceOp | AbortOp;

function buildTimeline(events: readonly GameEvent[], warnings: StateWarning[]): Op[] {
  const ops: Op[] = [];
  for (const ev of events) {
    switch (ev.type) {
      case 'DartThrown':
        ops.push({
          kind: 'dart',
          id: ev.seq,
          segment: ev.segment,
          source: ev.source,
          coords: ev.coords,
          receivedAt: ev.receivedAt,
          corrected: false,
        });
        break;
      case 'DartAdded': {
        const op: DartOp = {
          kind: 'dart',
          id: ev.seq,
          segment: ev.segment,
          source: ev.source,
          corrected: false,
        };
        if (ev.afterSeq === null) {
          ops.push(op);
        } else {
          const idx = ops.findIndex((o) => o.id === ev.afterSeq);
          if (idx === -1) {
            warn(
              warnings,
              ev.seq,
              'unknown-target',
              `DartAdded: seq ${ev.afterSeq} nicht gefunden`,
            );
          } else {
            ops.splice(idx + 1, 0, op);
          }
        }
        break;
      }
      case 'DartCorrected': {
        const target = ops.find((o): o is DartOp => o.kind === 'dart' && o.id === ev.dartId);
        if (!target) {
          warn(
            warnings,
            ev.seq,
            'unknown-target',
            `DartCorrected: Dart ${ev.dartId} nicht gefunden`,
          );
        } else {
          target.originalSegment ??= target.segment;
          target.originalSource ??= target.source;
          target.segment = ev.segment;
          target.source = 'manual';
          target.corrected = true;
        }
        break;
      }
      case 'DartRemoved': {
        const idx = ops.findIndex((o) => o.kind === 'dart' && o.id === ev.dartId);
        if (idx === -1) {
          warn(warnings, ev.seq, 'unknown-target', `DartRemoved: Dart ${ev.dartId} nicht gefunden`);
        } else {
          ops.splice(idx, 1);
        }
        break;
      }
      case 'BoardCleared':
        ops.push({ kind: 'clear', id: ev.seq });
        break;
      case 'TurnEnded':
        ops.push({ kind: 'advance', id: ev.seq, reason: ev.reason });
        break;
      case 'MatchAborted':
        ops.push({ kind: 'abort', id: ev.seq });
        break;
      case 'MatchCreated':
        warn(warnings, ev.seq, 'duplicate-match-created', 'Weiteres MatchCreated ignoriert');
        break;
      case 'Undo':
        break; // already resolved
    }
  }
  return ops;
}

// ---------------------------------------------------------------------------------------------
// Step 3: simulate the match
// ---------------------------------------------------------------------------------------------

class Simulation {
  readonly s: MatchState;
  private readonly rules: DartRules;
  private pendingNewSet = false;
  private legWinReason: 'checkout' | 'round-limit' = 'checkout';

  constructor(created: MatchCreatedEvent, warnings: StateWarning[]) {
    const config = x01ConfigSchema.parse(created.config);
    const players = created.players.map((p) => playerInfoSchema.parse(p));
    const ids = new Set(players.map((p) => p.id));
    if (players.length === 0) throw new Error('MatchCreated ohne Spieler');
    if (ids.size !== players.length) throw new Error('MatchCreated: doppelte Spieler-IDs');
    const zero = (): Record<string, number> => Object.fromEntries(players.map((p) => [p.id, 0]));
    this.rules = { inRule: config.inRule, outRule: config.outRule };
    this.s = {
      config,
      players,
      phase: 'throwing',
      legNo: 0,
      setNo: 1,
      starterId: '',
      legOrder: [],
      activePlayerId: '',
      legPlayers: {},
      legsWon: zero(),
      totalLegsWon: zero(),
      setsWon: zero(),
      turns: [],
      legOver: false,
      legWinnerId: null,
      legResults: [],
      matchWinnerId: null,
      matchResult: null,
      derived: [],
      warnings,
    };
    this.startLeg(created.seq);
  }

  apply(op: Op): void {
    switch (op.kind) {
      case 'dart':
        this.onDart(op);
        break;
      case 'clear':
        this.onAdvance(op.id, 'takeout');
        break;
      case 'advance':
        this.onAdvance(op.id, op.reason);
        break;
      case 'abort':
        if (this.isOver()) break;
        this.s.phase = 'aborted';
        break;
    }
  }

  // -- helpers ------------------------------------------------------------------------------

  private isOver(): boolean {
    return this.s.phase === 'finished' || this.s.phase === 'aborted';
  }

  private turn(): TurnRecord {
    return this.s.turns[this.s.turns.length - 1] as TurnRecord;
  }

  private lp(playerId: string): PlayerLegState {
    return this.s.legPlayers[playerId] as PlayerLegState;
  }

  private unfinished(): string[] {
    return this.s.legOrder.filter((id) => this.lp(id).finishedRank === null);
  }

  /** Lowest remaining first; ties go to the player who throws later in the leg. */
  private rankByRemaining(ids: readonly string[]): string[] {
    const order = this.s.legOrder;
    return [...ids].sort(
      (a, b) => this.lp(a).remaining - this.lp(b).remaining || order.indexOf(b) - order.indexOf(a),
    );
  }

  private pickStarter(): string {
    const { players, config, legResults, legNo } = this.s;
    const n = players.length;
    const legIndex = legNo - 1;
    switch (config.startOrder) {
      case 'fixed':
        return (players[0] as { id: string }).id;
      case 'rotate':
        return (players[legIndex % n] as { id: string }).id;
      case 'random':
        return (players[seededIndex(config.seed, legIndex, n)] as { id: string }).id;
      case 'loser-starts': {
        const prev = legResults[legResults.length - 1];
        if (!prev) return (players[0] as { id: string }).id;
        return (prev.ranking[prev.ranking.length - 1] as LegRanking).playerId;
      }
    }
  }

  // -- leg / turn lifecycle -----------------------------------------------------------------

  private startLeg(atSeq: number): void {
    const s = this.s;
    if (this.pendingNewSet) {
      s.setNo++;
      this.pendingNewSet = false;
    }
    s.legNo++;
    const starterId = this.pickStarter();
    const idx = s.players.findIndex((p) => p.id === starterId);
    s.legOrder = [...s.players.slice(idx), ...s.players.slice(0, idx)].map((p) => p.id);
    s.starterId = starterId;
    s.legPlayers = {};
    for (const p of s.players) {
      s.legPlayers[p.id] = {
        remaining: p.startScore ?? s.config.startScore,
        opened: s.config.inRule === 'straight',
        finishedRank: null,
        turnsTaken: 0,
      };
    }
    s.legOver = false;
    s.legWinnerId = null;
    s.derived.push({ type: 'LegStarted', atSeq, legNo: s.legNo, setNo: s.setNo, starterId });
    this.startTurn(starterId);
  }

  private startTurn(playerId: string): void {
    const s = this.s;
    const lp = this.lp(playerId);
    s.turns.push({
      index: s.turns.length,
      legNo: s.legNo,
      setNo: s.setNo,
      playerId,
      roundNo: lp.turnsTaken + 1,
      startRemaining: lp.remaining,
      startOpened: lp.opened,
      endRemaining: lp.remaining,
      scored: 0,
      darts: [],
      extraDarts: [],
      endReason: null,
      closed: false,
    });
    s.activePlayerId = playerId;
    s.phase = 'throwing';
  }

  private nextPlayer(): string {
    const { legOrder, activePlayerId } = this.s;
    const idx = legOrder.indexOf(activePlayerId);
    for (let i = 1; i <= legOrder.length; i++) {
      const candidate = legOrder[(idx + i) % legOrder.length] as string;
      if (this.lp(candidate).finishedRank === null) return candidate;
    }
    throw new Error('Kein Spieler mehr übrig, obwohl das Leg noch läuft');
  }

  private endTurn(turn: TurnRecord, reason: TurnEndReason, atSeq: number): void {
    turn.endReason = reason;
    this.s.phase = 'awaiting-takeout';
    this.s.derived.push({
      type: 'TurnEnded',
      atSeq,
      playerId: turn.playerId,
      turnIndex: turn.index,
      reason,
    });
  }

  private closeTurn(turn: TurnRecord, reason: TurnEndReason, atSeq: number): void {
    if (turn.endReason === null) this.endTurn(turn, reason, atSeq);
    turn.closed = true;
    this.lp(turn.playerId).turnsTaken++;
  }

  // -- darts --------------------------------------------------------------------------------

  private onDart(op: DartOp): void {
    const s = this.s;
    if (this.isOver()) {
      warn(s.warnings, op.id, 'event-after-end', 'Dart nach Spielende ignoriert');
      return;
    }
    const turn = this.turn();
    const lp = this.lp(turn.playerId);
    const base = {
      id: op.id,
      segment: op.segment,
      source: op.source,
      coords: op.coords,
      receivedAt: op.receivedAt,
      corrected: op.corrected,
      originalSegment: op.originalSegment,
      originalSource: op.originalSource,
      points: segmentPoints(op.segment),
    };

    if (s.phase === 'awaiting-takeout') {
      const extra: DartRecord = {
        ...base,
        dartNo: turn.darts.length + turn.extraDarts.length + 1,
        counted: false,
        opening: false,
        remainingBefore: lp.remaining,
        remainingAfter: lp.remaining,
        scored: 0,
        bust: false,
        checkout: false,
      };
      turn.extraDarts.push(extra);
      warn(s.warnings, op.id, 'extra-dart', 'Weiterer Dart erkannt, Takeout fehlt?');
      return;
    }

    const r = applyDart(lp.remaining, lp.opened, op.segment, this.rules);
    const rec: DartRecord = {
      ...base,
      dartNo: turn.darts.length + 1,
      counted: true,
      opening: r.opening,
      remainingBefore: lp.remaining,
      remainingAfter: r.remaining,
      scored: r.scored,
      bust: r.bust,
      checkout: r.checkout,
    };
    turn.darts.push(rec);

    if (r.bust) {
      lp.remaining = turn.startRemaining;
      lp.opened = turn.startOpened;
      rec.remainingAfter = lp.remaining;
      turn.endRemaining = lp.remaining;
      turn.scored = 0;
      this.endTurn(turn, 'bust', op.id);
      return;
    }
    lp.remaining = r.remaining;
    lp.opened = r.opened;
    turn.endRemaining = r.remaining;
    turn.scored = turn.startRemaining - r.remaining;
    if (r.checkout) {
      this.onCheckout(turn, op.id);
    } else if (turn.darts.length >= 3) {
      this.endTurn(turn, 'three-darts', op.id);
    }
  }

  private onCheckout(turn: TurnRecord, atSeq: number): void {
    const s = this.s;
    const lp = this.lp(turn.playerId);
    this.endTurn(turn, 'checkout', atSeq);
    const rank = s.legOrder.filter((id) => this.lp(id).finishedRank !== null).length + 1;
    lp.finishedRank = rank;
    s.derived.push({ type: 'PlayerFinished', atSeq, playerId: turn.playerId, rank });
    if (rank === 1) {
      s.legWinnerId = turn.playerId;
      this.legWinReason = 'checkout';
      this.awardLeg(turn.playerId, 'checkout', atSeq);
    }
    if (!s.config.continuePlaying || this.unfinished().length <= 1) {
      this.finalizeLeg();
      if (s.matchWinnerId !== null) this.finishMatch(atSeq);
    }
  }

  // -- advancing ----------------------------------------------------------------------------

  private onAdvance(atSeq: number, reason: 'takeout' | 'manual' | 'timeout'): void {
    const s = this.s;
    if (this.isOver()) {
      // A takeout after the last dart is normal; only an explicit button press is worth a note.
      if (reason !== 'takeout') {
        warn(s.warnings, atSeq, 'event-after-end', 'Spielerwechsel nach Spielende ignoriert');
      }
      return;
    }
    const turn = this.turn();
    // Board emptied before anything was thrown (start of a turn): nothing to hand over.
    if (reason === 'takeout' && turn.darts.length === 0 && turn.endReason === null) return;

    this.closeTurn(turn, reason, atSeq);
    if (s.legOver) {
      this.startLeg(atSeq);
      return;
    }
    if (this.checkRoundLimit(atSeq)) return;
    this.startTurn(this.nextPlayer());
  }

  /** Ends the leg if every unfinished player used up the round limit. Returns true if it did. */
  private checkRoundLimit(atSeq: number): boolean {
    const s = this.s;
    const limit = s.config.roundLimit;
    if (limit === null) return false;
    const unfinished = this.unfinished();
    if (unfinished.some((id) => this.lp(id).turnsTaken < limit)) return false;

    if (s.legWinnerId === null) {
      const winner = this.rankByRemaining(unfinished)[0] as string;
      s.legWinnerId = winner;
      this.legWinReason = 'round-limit';
      this.awardLeg(winner, 'round-limit', atSeq);
    }
    this.finalizeLeg();
    if (s.matchWinnerId !== null) {
      this.finishMatch(atSeq);
    } else {
      this.startLeg(atSeq);
    }
    return true;
  }

  // -- results ------------------------------------------------------------------------------

  private awardLeg(playerId: string, reason: 'checkout' | 'round-limit', atSeq: number): void {
    const s = this.s;
    s.derived.push({ type: 'LegWon', atSeq, playerId, legNo: s.legNo, reason });
    s.legsWon[playerId] = (s.legsWon[playerId] as number) + 1;
    s.totalLegsWon[playerId] = (s.totalLegsWon[playerId] as number) + 1;
    if ((s.legsWon[playerId] as number) < s.config.legsToWin) return;

    if (s.config.setsToWin === null) {
      s.matchWinnerId = playerId;
      return;
    }
    s.setsWon[playerId] = (s.setsWon[playerId] as number) + 1;
    s.derived.push({ type: 'SetWon', atSeq, playerId, setNo: s.setNo });
    for (const id of Object.keys(s.legsWon)) s.legsWon[id] = 0;
    if ((s.setsWon[playerId] as number) >= s.config.setsToWin) {
      s.matchWinnerId = playerId;
    } else {
      this.pendingNewSet = true;
    }
  }

  /** Fixes the placements of the current leg and marks it as over. */
  private finalizeLeg(): void {
    const s = this.s;
    const finished = s.legOrder
      .filter((id) => this.lp(id).finishedRank !== null)
      .sort((a, b) => (this.lp(a).finishedRank as number) - (this.lp(b).finishedRank as number));
    const rest = this.rankByRemaining(this.unfinished());
    const ranking: LegRanking[] = [
      ...finished.map((id) => ({
        playerId: id,
        rank: this.lp(id).finishedRank as number,
        remaining: 0,
        finished: true,
      })),
      ...rest.map((id, i) => ({
        playerId: id,
        rank: finished.length + i + 1,
        remaining: this.lp(id).remaining,
        finished: false,
      })),
    ];
    s.legResults.push({
      legNo: s.legNo,
      setNo: s.setNo,
      winnerId: s.legWinnerId as string,
      reason: this.legWinReason,
      ranking,
    });
    s.legOver = true;
  }

  private finishMatch(atSeq: number): void {
    const s = this.s;
    const winnerId = s.matchWinnerId as string;
    const lastLeg = s.legResults[s.legResults.length - 1];
    const legRank = (id: string): number =>
      lastLeg?.ranking.find((r) => r.playerId === id)?.rank ?? Number.MAX_SAFE_INTEGER;
    const seat = (id: string): number => s.players.findIndex((p) => p.id === id);
    const order = s.players
      .map((p) => p.id)
      .sort((a, b) => {
        if (a === winnerId) return -1;
        if (b === winnerId) return 1;
        return (
          (s.setsWon[b] as number) - (s.setsWon[a] as number) ||
          (s.totalLegsWon[b] as number) - (s.totalLegsWon[a] as number) ||
          legRank(a) - legRank(b) ||
          seat(a) - seat(b)
        );
      });
    const ranking: MatchRanking[] = order.map((id, i) => ({
      playerId: id,
      rank: i + 1,
      setsWon: s.setsWon[id] as number,
      legsWon: s.totalLegsWon[id] as number,
    }));
    s.matchResult = { winnerId, ranking };
    this.turn().closed = true;
    s.phase = 'finished';
    s.derived.push({ type: 'MatchEnded', atSeq, winnerId });
  }
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * Computes the match state from the event log (PLAN.md §5). Pure and deterministic: the same log
 * always yields the same state; corrections and undo are just more events.
 * Throws on a malformed log (not starting with MatchCreated, seq not increasing, bad config).
 */
export function reduce(events: readonly GameEvent[]): MatchState {
  const warnings: StateWarning[] = [];
  const active = resolveActive(events, warnings);
  const first = active[0];
  if (!first || first.type !== 'MatchCreated') {
    throw new Error('Event-Log muss mit MatchCreated beginnen');
  }
  const ops = buildTimeline(active.slice(1), warnings);
  const sim = new Simulation(first, warnings);
  for (const op of ops) sim.apply(op);
  sim.s.warnings.sort((a, b) => a.seq - b.seq);
  return sim.s;
}
