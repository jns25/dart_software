import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { ConnectionMonitor } from './connection';
import { backupBeforeImport, describeBackups, manualBackup } from './db/backup';
import { exportAll, importAll, ImportError } from './db/export';
import { computeStats, playerStats, STATS_RANGES } from './db/player-stats';
import type { StatsRange } from './db/player-stats';
import { projectDarts } from './db/projection';
import { SourceLog } from './db/source-log';
import { SqliteSettingsRepository, SqliteTemplateRepository } from './db/sqlite-user-data';
import {
  checkSetting,
  MemorySettingsRepository,
  MemoryTemplateRepository,
  templateInputSchema,
} from './user-data';
import type { SettingsRepository, TemplateRepository } from './user-data';
import type { ServerConfig } from './config';
import { SqliteEventStore } from './db/sqlite-event-store';
import { SqlitePlayerRepository } from './db/sqlite-players';
import type { Storage } from './db/database';
import { MemoryEventStore } from './event-store';
import type { EventStore } from './event-store';
import { GameService } from './game-service';
import { newPlayerSchema, playerPatchSchema, PlayerRegistry } from './players';
import {
  credentialsFromEnv,
  deleteCredentials,
  readSourceChoice,
  readStoredCredentials,
  saveCredentials,
  saveSourceChoice,
} from './source-settings';
import type { AutodartsCredentials } from './sources/autodarts-cloud';
import { testAutodartsConnection } from './sources/autodarts-test';
import type { ConnectionTestResult } from './sources/autodarts-test';
import { SourceManager } from './sources/manager';
import type { Updater } from './updater';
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
  /** Folder for `autodarts.json` and `wurfquelle.json`; without it the choice only lives in memory (tests). */
  dataDir?: string;
  /** Login for Autodarts, overriding the stored one (tests). */
  credentials?: AutodartsCredentials;
  /** Checks GitHub for a newer release and installs it; without one the update routes report "aus". */
  updater?: Updater;
  /** Replaces the connection test (tests). */
  testConnection?: (credentials: AutodartsCredentials) => Promise<ConnectionTestResult>;
}

export interface App {
  fastify: FastifyInstance;
  service: GameService;
  players: PlayerRegistry;
  settings: SettingsRepository;
  templates: TemplateRepository;
  /** Raw throw-source messages (only with a database). */
  sourceLog: SourceLog | undefined;
  sources: SourceManager;
  updater: Updater | undefined;
  /** Starts the sources and begins listening; resolves with the port actually used. */
  listen(): Promise<number>;
  close(): Promise<void>;
}

const DEMO_PLAYERS = ['Jonas', 'Lisa', 'Tom', 'Anna'];

export async function buildApp(options: AppOptions): Promise<App> {
  const { config } = options;
  const fastify = Fastify({ logger: options.logger ?? true });

  const storage = options.storage;
  // Raw messages of the throw source, for finding out what the board really sends.
  const sourceLog = storage && !storage.readOnly ? new SourceLog(storage.db) : undefined;
  sourceLog?.prune();

  // The login: environment variables win, then the file from the settings screen.
  let credentials: AutodartsCredentials | null =
    options.credentials ??
    credentialsFromEnv() ??
    (options.dataDir ? readStoredCredentials(options.dataDir) : null);
  const initial = (options.dataDir ? readSourceChoice(options.dataDir) : null) ?? config.source;
  const sources = new SourceManager({
    initial,
    credentials,
    simulatorSeed: options.simulatorSeed,
    onRaw: (text) => sourceLog?.record('autodarts', text.slice(0, 4000)),
  });

  const players = storage
    ? new PlayerRegistry(undefined, undefined, new SqlitePlayerRepository(storage.db))
    : new PlayerRegistry();
  const store =
    options.store ??
    (storage
      ? new SqliteEventStore(storage.db, options.appVersion ?? 'dev')
      : new MemoryEventStore());
  // Demo players only fill an empty list, and never touch a database that is read-only.
  if (
    config.seedPlayers &&
    initial === 'simulator' &&
    !storage?.readOnly &&
    players.list().length === 0
  ) {
    for (const name of DEMO_PLAYERS) players.create({ name });
  }

  const settings: SettingsRepository = storage
    ? new SqliteSettingsRepository(storage.db)
    : new MemorySettingsRepository();
  const templates: TemplateRepository = storage
    ? new SqliteTemplateRepository(storage.db)
    : new MemoryTemplateRepository();
  const monitor = new ConnectionMonitor([sources]);
  const service = new GameService({
    store,
    readOnlyNotice: storage?.readOnly ? storage.notice : null,
    log: (message) => fastify.log.error(message),
    players,
    sources: [sources],
    monitor,
    simulator: () => sources.simulator,
    onState:
      storage && !storage.readOnly
        ? (matchId, state) => projectDarts(storage.db, matchId, state)
        : undefined,
  });

  service.resume();

  // A database from a newer version stays untouched: player changes are refused as well.
  if (storage?.readOnly) {
    fastify.addHook('preHandler', async (request, reply) => {
      const guarded = ['/api/players', '/api/settings', '/api/templates', '/api/import'];
      if (request.method !== 'GET' && guarded.some((prefix) => request.url.startsWith(prefix))) {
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
  fastify.get<{ Params: { id: string }; Querystring: { range?: string; simulator?: string } }>(
    '/api/players/:id/stats',
    async (request, reply) => {
      const range = request.query.range ?? 'all';
      if (!(STATS_RANGES as readonly string[]).includes(range)) {
        return reply.code(400).send({ error: 'Ungültiger Zeitraum' });
      }
      const base = {
        playerId: request.params.id,
        range: range as StatsRange,
        includeSimulator: request.query.simulator === '1',
      };
      return storage
        ? playerStats(storage.db, request.params.id, base)
        : computeStats(base, [], []);
    },
  );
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

  // -- settings, templates -------------------------------------------------------------------
  fastify.get('/api/settings', async () => settings.all());
  fastify.put('/api/settings', async (request, reply) => {
    const body = request.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return reply.code(400).send({ error: 'Erwartet ein Objekt mit Einstellungen' });
    }
    for (const [key, value] of Object.entries(body)) {
      const problem = checkSetting(key, value);
      if (problem) return reply.code(400).send({ error: problem });
    }
    settings.setMany(body as Record<string, unknown>);
    return settings.all();
  });
  fastify.delete('/api/settings', async () => {
    settings.clear();
    return settings.all();
  });

  fastify.get('/api/templates', async () => templates.all());
  fastify.post('/api/templates', async (request, reply) => {
    const body = templateInputSchema.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Vorlage' });
    return reply.code(201).send(templates.save(body.data.name, body.data.config));
  });
  fastify.delete<{ Params: { id: string } }>('/api/templates/:id', async (request, reply) => {
    if (!templates.remove(request.params.id)) {
      return reply.code(404).send({ error: 'Vorlage nicht gefunden' });
    }
    return reply.code(204).send();
  });

  // -- throw source ---------------------------------------------------------------------------
  const sourceView = () => ({
    active: sources.active,
    autodarts: {
      email: credentials?.email ?? '',
      boardId: credentials?.boardId ?? '',
      hasPassword: credentials !== null,
      /** Login comes from environment variables and cannot be changed here. */
      fromEnvironment: credentialsFromEnv() !== null,
      canSave: options.dataDir !== undefined,
    },
  });
  const credentialsBody = z.object({
    email: z.string().trim().min(1, 'E-Mail fehlt'),
    password: z.string().optional(),
    boardId: z.string().trim().min(1, 'Board-ID fehlt'),
  });
  /** The login from the form; an empty password means "keep the stored one". */
  const resolveCredentials = (body: unknown): AutodartsCredentials | string => {
    const parsed = credentialsBody.safeParse(body);
    if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Ungültige Angaben';
    const password = parsed.data.password || credentials?.password;
    if (!password) return 'Passwort fehlt';
    return { email: parsed.data.email, password, boardId: parsed.data.boardId };
  };

  fastify.get('/api/source', async () => sourceView());
  fastify.get('/api/source/log', async () => sources.diagnostics());
  // The raw messages as a text file, to hand over when the board sends something unexpected.
  fastify.get('/api/source/raw', async (_request, reply) => {
    const rows = (sourceLog?.recent(300) ?? []).reverse();
    const text = rows.map((r) => `${r.receivedAt} [${r.source}] ${r.message}`).join('\n');
    return reply
      .header('content-type', 'text/plain; charset=utf-8')
      .header('content-disposition', 'attachment; filename="autodarts-mitschnitt.txt"')
      .send(text === '' ? 'Noch keine Nachrichten mitgeschrieben.\n' : `${text}\n`);
  });
  fastify.put('/api/source', async (request, reply) => {
    const body = z.object({ active: z.enum(['simulator', 'autodarts']) }).safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Wurfquelle' });
    await sources.select(body.data.active);
    if (options.dataDir) saveSourceChoice(options.dataDir, body.data.active);
    service.touch();
    return sourceView();
  });
  fastify.put('/api/source/autodarts', async (request, reply) => {
    if (credentialsFromEnv()) {
      return reply
        .code(409)
        .send({ error: 'Die Zugangsdaten kommen aus Umgebungsvariablen und sind hier gesperrt.' });
    }
    if (!options.dataDir) return reply.code(501).send({ error: 'Kein Datenordner aktiv' });
    const resolved = resolveCredentials(request.body);
    if (typeof resolved === 'string') return reply.code(400).send({ error: resolved });
    saveCredentials(options.dataDir, resolved);
    credentials = resolved;
    await sources.setCredentials(resolved);
    service.touch();
    return sourceView();
  });
  fastify.delete('/api/source/autodarts', async (_request, reply) => {
    if (credentialsFromEnv()) {
      return reply
        .code(409)
        .send({ error: 'Die Zugangsdaten kommen aus Umgebungsvariablen und sind hier gesperrt.' });
    }
    if (!options.dataDir) return reply.code(501).send({ error: 'Kein Datenordner aktiv' });
    deleteCredentials(options.dataDir);
    credentials = null;
    await sources.setCredentials(null);
    service.touch();
    return sourceView();
  });
  // Tries the login from the form without saving it and without touching the running connection.
  fastify.post('/api/source/autodarts/test', async (request, reply) => {
    const resolved = resolveCredentials(request.body);
    if (typeof resolved === 'string') return reply.code(400).send({ error: resolved });
    return (options.testConnection ?? testAutodartsConnection)(resolved);
  });

  // -- updates ----------------------------------------------------------------------------
  const updater = options.updater;
  const updatesOn = () => settings.all().updateCheck !== false;
  fastify.get('/api/update', async (_request, reply) => {
    if (!updater) return reply.code(501).send({ error: 'Updates sind nicht eingerichtet' });
    return { ...updater.view(), autoCheck: updatesOn() };
  });
  // Asks GitHub now (the start screen calls this on load, so a new version shows up at once).
  fastify.post('/api/update/check', async (_request, reply) => {
    if (!updater) return reply.code(501).send({ error: 'Updates sind nicht eingerichtet' });
    return { ...(await updater.check()), autoCheck: updatesOn() };
  });
  fastify.post('/api/update/install', async (_request, reply) => {
    if (!updater) return reply.code(501).send({ error: 'Updates sind nicht eingerichtet' });
    const match = service.snapshot().match;
    if (match && (match.state.phase === 'throwing' || match.state.phase === 'awaiting-takeout')) {
      return reply
        .code(409)
        .send({ error: 'Es läuft ein Spiel. Erst beenden, dann aktualisieren.' });
    }
    const reason = updater.refuse();
    if (reason) return reply.code(409).send({ error: reason });
    return reply.code(202).send({ ...updater.start(), autoCheck: updatesOn() });
  });

  // -- export, import, backups ---------------------------------------------------------------
  const now = () => new Date();
  const version = options.appVersion ?? 'dev';
  fastify.get('/api/export', async (_request, reply) => {
    if (!storage) return reply.code(501).send({ error: 'Kein Datenspeicher aktiv' });
    const data = exportAll(storage.db, version, now());
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header(
        'content-disposition',
        `attachment; filename="willy-pally-export-${data.exportedAt.slice(0, 10)}.json"`,
      )
      .send(JSON.stringify(data));
  });
  fastify.post('/api/import', { bodyLimit: 256 * 1024 * 1024 }, async (request, reply) => {
    if (!storage) return reply.code(501).send({ error: 'Kein Datenspeicher aktiv' });
    try {
      // A copy first: an import only adds, but the way back should always exist.
      const backup = storage.backupDir
        ? backupBeforeImport(storage.db, storage.backupDir, storage.name, now())
        : null;
      const report = importAll(storage.db, request.body);
      service.touch();
      return { ...report, backup };
    } catch (error) {
      if (error instanceof ImportError) return reply.code(400).send({ error: error.message });
      throw error;
    }
  });
  fastify.get('/api/backups', async () =>
    storage?.backupDir ? describeBackups(storage.backupDir, storage.name) : [],
  );
  fastify.post('/api/backups', async (_request, reply) => {
    if (!storage?.backupDir) return reply.code(501).send({ error: 'Kein Datenspeicher aktiv' });
    manualBackup(storage.db, storage.backupDir, storage.name, now());
    return reply.code(201).send(describeBackups(storage.backupDir, storage.name));
  });
  fastify.get<{ Params: { name: string } }>('/api/backups/:name', async (request, reply) => {
    const dir = storage?.backupDir;
    // Only names from the listing: no path can sneak in.
    const known = dir
      ? describeBackups(dir, storage.name).find((b) => b.name === request.params.name)
      : null;
    if (!dir || !known) return reply.code(404).send({ error: 'Sicherung nicht gefunden' });
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', `attachment; filename="${known.name}"`)
      .send(createReadStream(join(dir, known.name)));
  });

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
    settings,
    templates,
    sourceLog,
    sources,
    updater,
    async listen() {
      await sources.start();
      await fastify.listen({ host: config.host, port: config.port });
      const address = fastify.server.address();
      return typeof address === 'object' && address ? address.port : config.port;
    },
    async close() {
      await hub.close();
      await sources.stop();
      await fastify.close();
      storage?.db.close();
    },
  };
}
