import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { ConnectionMonitor } from './connection';
import type { ServerConfig } from './config';
import { SqliteEventStore } from './db/sqlite-event-store';
import { SqlitePlayerRepository } from './db/sqlite-players';
import type { Storage } from './db/database';
import { MemoryEventStore } from './event-store';
import type { EventStore } from './event-store';
import { GameService } from './game-service';
import { newPlayerSchema, playerPatchSchema, PlayerRegistry } from './players';
import { SimulatorSource } from './sources/simulator';
import type { ThrowSource } from './sources/types';
import { attachWebSocket } from './ws';

export interface AppOptions {
  config: ServerConfig;
  /** Fastify logger; tests pass `false`. */
  logger?: boolean;
  store?: EventStore;
  /** Seed for simulated throws (tests). */
  simulatorSeed?: number;
  /** WebSocket ping interval in ms (tests use a short one). */
  heartbeatMs?: number;
  /** Folder with the built web app; served at `/` when it exists. */
  webDir?: string;
  /** Folder with sound packs (`<pack>/manifest.json` plus audio files); served at `/sounds/`. */
  soundsDir?: string;
  /** The opened database. Without it everything lives in memory (tests). */
  storage?: Storage;
  /** Version recorded with new matches. */
  appVersion?: string;
}

export interface App {
  fastify: FastifyInstance;
  service: GameService;
  players: PlayerRegistry;
  simulator: SimulatorSource | undefined;
  /** Starts the sources and begins listening; resolves with the port actually used. */
  listen(): Promise<number>;
  close(): Promise<void>;
}

const DEMO_PLAYERS = ['Jonas', 'Lisa', 'Tom', 'Anna'];

export async function buildApp(options: AppOptions): Promise<App> {
  const { config } = options;
  const fastify = Fastify({ logger: options.logger ?? true });

  let simulator: SimulatorSource | undefined;
  const sources: ThrowSource[] = [];
  if (config.source === 'simulator') {
    simulator = new SimulatorSource({ seed: options.simulatorSeed });
    sources.push(simulator);
  } else {
    throw new Error(
      'Die darts-caller-Anbindung ist noch nicht implementiert (Phase 0/2). Nutze WP_SOURCE=simulator.',
    );
  }

  const storage = options.storage;
  const players = storage
    ? new PlayerRegistry(undefined, undefined, new SqlitePlayerRepository(storage.db))
    : new PlayerRegistry();
  const store =
    options.store ??
    (storage
      ? new SqliteEventStore(storage.db, options.appVersion ?? 'dev')
      : new MemoryEventStore());
  // Demo players only fill an empty list, and never touch a database that is read-only.
  if (config.seedPlayers && simulator && !storage?.readOnly && players.list().length === 0) {
    for (const name of DEMO_PLAYERS) players.create({ name });
  }

  const monitor = new ConnectionMonitor(sources);
  const service = new GameService({
    store,
    readOnlyNotice: storage?.readOnly ? storage.notice : null,
    log: (message) => fastify.log.error(message),
    players,
    sources,
    monitor,
    simulator,
  });

  service.resume();

  // A database from a newer version stays untouched: player changes are refused as well.
  if (storage?.readOnly) {
    fastify.addHook('preHandler', async (request, reply) => {
      if (request.method !== 'GET' && request.url.startsWith('/api/players')) {
        return reply.code(409).send({ error: storage.notice });
      }
    });
  }

  if (options.webDir && existsSync(options.webDir)) {
    await fastify.register(fastifyStatic, { root: options.webDir });
  }

  const soundsDir = options.soundsDir;
  if (soundsDir && existsSync(soundsDir)) {
    await fastify.register(fastifyStatic, {
      root: soundsDir,
      prefix: '/sounds/',
      decorateReply: false,
    });
  }
  // Names of the packs that can be chosen in the settings (the built-in one is not listed).
  fastify.get('/api/sounds', async () => {
    if (!soundsDir || !existsSync(soundsDir)) return [];
    return readdirSync(soundsDir, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(soundsDir, entry.name, 'manifest.json')),
      )
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'de'));
  });

  fastify.get('/api/health', async () => ({ ok: true }));
  fastify.get('/api/state', async () => service.snapshot());

  fastify.get('/api/players', async () => players.list());
  fastify.post('/api/players', async (request, reply) => {
    const body = newPlayerSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Spielerdaten' });
    const player = players.create(body.data);
    service.touch();
    return reply.code(201).send(player);
  });
  fastify.patch<{ Params: { id: string } }>('/api/players/:id', async (request, reply) => {
    const body = playerPatchSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Spielerdaten' });
    const player = players.update(request.params.id, body.data);
    if (!player) return reply.code(404).send({ error: 'Spieler nicht gefunden' });
    service.touch();
    return player;
  });
  for (const [action, archived] of [
    ['archive', true],
    ['unarchive', false],
  ] as const) {
    fastify.post<{ Params: { id: string } }>(
      `/api/players/:id/${action}`,
      async (request, reply) => {
        const player = players.setArchived(request.params.id, archived);
        if (!player) return reply.code(404).send({ error: 'Spieler nicht gefunden' });
        service.touch();
        return player;
      },
    );
  }

  const hub = attachWebSocket(
    fastify.server,
    service,
    { error: (obj, msg) => fastify.log.error(obj as object, msg) },
    options.heartbeatMs,
  );

  return {
    fastify,
    service,
    players,
    simulator,
    async listen() {
      for (const source of sources) await source.start();
      await fastify.listen({ host: config.host, port: config.port });
      const address = fastify.server.address();
      return typeof address === 'object' && address ? address.port : config.port;
    },
    async close() {
      await hub.close();
      for (const source of sources) await source.stop();
      await fastify.close();
      storage?.db.close();
    },
  };
}
