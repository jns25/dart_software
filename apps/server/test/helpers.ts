import { parseSegment } from '@willy-pally/engine';
import type { Segment } from '@willy-pally/engine';
import { ConnectionMonitor } from '../src/connection';
import { MemoryEventStore } from '../src/event-store';
import { GameService } from '../src/game-service';
import { PlayerRegistry } from '../src/players';
import type { Command } from '../src/protocol';
import { SimulatorSource } from '../src/sources/simulator';

export function seg(label: string): Segment {
  const s = parseSegment(label);
  if (!s) throw new Error(`Unbekanntes Segment ${label}`);
  return s;
}

export interface Harness {
  service: GameService;
  simulator: SimulatorSource;
  players: PlayerRegistry;
  store: MemoryEventStore;
  monitor: ConnectionMonitor;
  playerIds: string[];
  /** Runs a command given as a plain object (defaults filled in by the schema is not applied here). */
  run(command: Command): void;
}

export async function makeHarness(names = ['Anna', 'Bert', 'Cora'], seed = 1): Promise<Harness> {
  const simulator = new SimulatorSource({ seed });
  await simulator.start();
  const players = new PlayerRegistry();
  const playerIds = names.map((name) => players.create({ name }).id);
  const store = new MemoryEventStore();
  const monitor = new ConnectionMonitor([simulator]);
  const service = new GameService({ store, players, sources: [simulator], monitor, simulator });
  return { service, simulator, players, store, monitor, playerIds, run: (c) => service.execute(c) };
}
