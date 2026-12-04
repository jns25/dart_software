import { EventEmitter } from 'node:events';
import { randomInt, randomUUID } from 'node:crypto';
import { checkoutDisplay, reduce, undoTarget, triple } from '@willy-pally/engine';
import type { GameEvent, GameEventBody, MatchState, PlayerInfo } from '@willy-pally/engine';
import type { ConnectionMonitor } from './connection';
import type { EventStore, MatchStatus } from './event-store';
import type { PlayerRegistry } from './players';
import type { Command, MatchView, Snapshot } from './protocol';
import type { SimulatorSource } from './sources/simulator';
import type { DartInput, ThrowSource } from './sources/types';

/** A command the server refuses; `code` is machine-readable, `message` is shown to the user. */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CommandError';
  }
}

export interface GameServiceDeps {
  store: EventStore;
  players: PlayerRegistry;
  sources: readonly ThrowSource[];
  monitor: ConnectionMonitor;
  /** Returns the simulator while it is the active source (it can change while the server runs). */
  simulator?: SimulatorSource | (() => SimulatorSource | undefined);
  now?: () => Date;
  newId?: () => string;
  /** The data cannot be changed (database from a newer version): every command is refused with this text. */
  readOnlyNotice?: string | null;
  /** Receives problems that must not stop the server, e.g. an unreadable stored match. */
  log?: (message: string) => void;
  /** Called with the new state after every event, e.g. to keep the statistics projection current. */
  onState?: (matchId: string, state: MatchState) => void;
}

interface CurrentMatch {
  id: string;
  startedAt: string;
  events: GameEvent[];
  state: MatchState;
  view: MatchView;
  /** What the store has recorded about how this match stands. */
  status: MatchStatus;
}

function isActive(state: MatchState): boolean {
  return state.phase === 'throwing' || state.phase === 'awaiting-takeout';
}

/**
 * Turns commands and throw-source events into match events and keeps the current match state.
 * Emits `change` whenever the snapshot sent to the browsers differs.
 */
export class GameService extends EventEmitter<{ change: [] }> {
  private current: CurrentMatch | null = null;
  private version = 0;
  private readonly newId: () => string;

  constructor(private readonly deps: GameServiceDeps) {
    super();
    this.newId = deps.newId ?? randomUUID;
    for (const source of deps.sources) {
      source.on('dart', (dart) => this.onDart(dart));
      source.on('board-cleared', () => this.onBoardCleared());
    }
    deps.monitor.on('change', () => this.touch());
  }

  snapshot(): Snapshot {
    return {
      version: this.version,
      players: this.deps.players.list(),
      connection: this.deps.monitor.view(),
      simulator: this.simulator() !== undefined,
      match: this.current?.view ?? null,
      storageNotice: this.deps.readOnlyNotice ?? null,
    };
  }

  /** Call after anything outside the service changed the snapshot (e.g. the player list). */
  touch(): void {
    this.version += 1;
    this.emit('change');
  }

  /** Picks up the match that was running when the server stopped (call once after construction). */
  resume(): void {
    const stored = this.deps.store.latestRunning();
    if (!stored) return;
    try {
      const events = this.deps.store.list(stored.id);
      if (events.length > 0) this.setCurrent(stored.id, stored.startedAt, events, stored.status);
    } catch (error) {
      this.deps.log?.(
        `Das laufende Spiel ${stored.id} konnte nicht geladen werden: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  // -- throw sources ------------------------------------------------------------------------

  private onDart(dart: DartInput): void {
    if (this.deps.readOnlyNotice) return;
    if (!this.current || !isActive(this.current.state)) return;
    this.append({
      type: 'DartThrown',
      segment: dart.segment,
      source: dart.source,
      coords: dart.coords,
      receivedAt: dart.receivedAt,
    });
  }

  private onBoardCleared(): void {
    if (this.deps.readOnlyNotice) return;
    if (!this.current || !isActive(this.current.state)) return;
    this.append({ type: 'BoardCleared' });
  }

  // -- commands -----------------------------------------------------------------------------

  execute(command: Command): void {
    if (this.deps.readOnlyNotice) throw new CommandError('read-only', this.deps.readOnlyNotice);
    switch (command.type) {
      case 'createMatch':
        return this.createMatch(command);
      case 'abortMatch':
        this.requireActive();
        return this.append({ type: 'MatchAborted' });
      case 'undo': {
        const match = this.requireMatch();
        const target = undoTarget(match.events);
        if (target === null)
          throw new CommandError('nothing-to-undo', 'Nichts zum Rückgängigmachen');
        return this.append({ type: 'Undo', targetSeq: target });
      }
      case 'nextPlayer':
        this.requireActive();
        return this.append({ type: 'TurnEnded', reason: 'manual' });
      case 'addDart': {
        const match = this.requireMatch();
        if (command.afterSeq !== null) {
          const anchor = match.events.find((e) => e.seq === command.afterSeq);
          const anchorable = ['DartThrown', 'DartAdded', 'BoardCleared', 'TurnEnded'];
          if (!anchor || !anchorable.includes(anchor.type)) {
            throw new CommandError('unknown-target', `Ereignis ${command.afterSeq} nicht gefunden`);
          }
        }
        return this.append({
          type: 'DartAdded',
          segment: command.segment,
          source: 'manual',
          afterSeq: command.afterSeq,
        });
      }
      case 'correctDart':
        this.requireDart(command.dartId);
        return this.append({
          type: 'DartCorrected',
          dartId: command.dartId,
          segment: command.segment,
        });
      case 'removeDart':
        this.requireDart(command.dartId);
        return this.append({ type: 'DartRemoved', dartId: command.dartId });
      case 'simThrow':
        return this.requireSimulator().throwSegment(command.segment);
      case 'simThrowAt':
        return this.requireSimulator().throwAtPoint({ x: command.x, y: command.y });
      case 'simTakeout':
        return this.requireSimulator().takeout();
      case 'simConnection': {
        const simulator = this.requireSimulator();
        // start()/stop() only flip a flag and emit, so there is nothing to wait for.
        void (command.connected ? simulator.start() : simulator.stop());
        return;
      }
      case 'simRandom': {
        const simulator = this.requireSimulator();
        const match = this.requireMatch();
        // Aim like a player would: at the suggested finish or setup, otherwise at the triple 20.
        const display = checkoutDisplay(match.state);
        const aim = display.checkout?.[0] ?? display.setup?.segment ?? triple(20);
        return simulator.throwAimed(aim, command.sigma ?? 22);
      }
    }
  }

  private createMatch(command: Extract<Command, { type: 'createMatch' }>): void {
    const connection = this.deps.monitor.view();
    if (!connection.canStart) {
      throw new CommandError(
        'not-ready',
        connection.reason ?? 'Keine Verbindung zur Wurferkennung',
      );
    }
    const ids = command.playerIds;
    if (new Set(ids).size !== ids.length) {
      throw new CommandError('duplicate-player', 'Ein Spieler ist doppelt ausgewählt');
    }
    const players: PlayerInfo[] = ids.map((id) => {
      const player = this.deps.players.get(id);
      if (!player) throw new CommandError('unknown-player', `Spieler ${id} existiert nicht`);
      if (player.archivedAt !== null) {
        throw new CommandError('archived-player', `${player.name} ist archiviert`);
      }
      return { id: player.id, name: player.name };
    });

    // Starting a new match closes a running one; it stays in the log as aborted.
    if (this.current && isActive(this.current.state)) this.append({ type: 'MatchAborted' });

    let config = command.config;
    if (config.startOrder === 'random' && config.seed === 0) {
      config = { ...config, seed: randomInt(1, 2 ** 31 - 1) };
    }
    const matchId = this.newId();
    const created = this.deps.store.append(matchId, { type: 'MatchCreated', config, players });
    this.setCurrent(matchId, created.createdAt ?? this.nowIso(), [created]);
  }

  // -- internals ----------------------------------------------------------------------------

  private requireMatch(): CurrentMatch {
    if (!this.current) throw new CommandError('no-match', 'Es läuft kein Spiel');
    return this.current;
  }

  private requireActive(): CurrentMatch {
    const match = this.requireMatch();
    if (!isActive(match.state))
      throw new CommandError('match-over', 'Das Spiel ist bereits beendet');
    return match;
  }

  private requireDart(dartId: number): void {
    const match = this.requireMatch();
    const known = match.state.turns.some(
      (t) => t.darts.some((d) => d.id === dartId) || t.extraDarts.some((d) => d.id === dartId),
    );
    if (!known) throw new CommandError('unknown-target', `Dart ${dartId} nicht gefunden`);
  }

  private requireSimulator(): SimulatorSource {
    const simulator = this.simulator();
    if (!simulator) throw new CommandError('no-simulator', 'Der Simulator ist nicht aktiv');
    return simulator;
  }

  private simulator(): SimulatorSource | undefined {
    const { simulator } = this.deps;
    return typeof simulator === 'function' ? simulator() : simulator;
  }

  private append(body: GameEventBody): void {
    const match = this.requireMatch();
    const event = this.deps.store.append(match.id, body);
    this.setCurrent(match.id, match.startedAt, [...match.events, event]);
  }

  private setCurrent(
    id: string,
    startedAt: string,
    events: GameEvent[],
    recorded: MatchStatus = 'running',
  ): void {
    const state = reduce(events);
    const status: MatchStatus =
      state.phase === 'finished' ? 'finished' : state.phase === 'aborted' ? 'aborted' : 'running';
    if (status !== recorded) {
      const ranks = Object.fromEntries(
        (state.matchResult?.ranking ?? []).map((entry) => [entry.playerId, entry.rank]),
      );
      this.deps.store.setStatus(id, status, ranks);
    }
    this.current = {
      status,
      id,
      startedAt,
      events,
      state,
      view: {
        id,
        startedAt,
        eventCount: events.length,
        state,
        checkout: checkoutDisplay(state),
        undoTarget: undoTarget(events),
      },
    };
    try {
      this.deps.onState?.(id, state);
    } catch (error) {
      // The projection can be rebuilt from the events, so it must never stop the game.
      this.deps.log?.(
        `Statistik konnte nicht aktualisiert werden: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.touch();
  }

  private nowIso(): string {
    return (this.deps.now?.() ?? new Date()).toISOString();
  }
}
