import { gameEventSchema, reduce, x01ConfigSchema } from '@willy-pally/engine';
import type { GameEvent } from '@willy-pally/engine';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { checkSetting } from '../user-data';
import { projectDarts } from './projection';

export const EXPORT_FORMAT = 'willy-pally-export';
export const EXPORT_VERSION = 1;

const playerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  callName: z.string().min(1),
  color: z.string(),
  walkonSound: z.string().nullable().default(null),
  createdAt: z.string(),
  archivedAt: z.string().nullable(),
});

const matchSchema = z.object({
  id: z.string().min(1),
  mode: z.string().default('x01'),
  config: x01ConfigSchema,
  status: z.enum(['running', 'finished', 'aborted']),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  appVersion: z.string(),
  players: z.array(
    z.object({
      playerId: z.string(),
      seat: z.number().int(),
      teamId: z.string().nullable().default(null),
      finalRank: z.number().int().nullable(),
    }),
  ),
  events: z.array(
    z.object({
      seq: z.number().int().min(1),
      type: z.string(),
      payload: z.record(z.string(), z.unknown()),
      createdAt: z.string(),
    }),
  ),
});

const templateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  config: x01ConfigSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const exportSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.number().int().min(1),
  exportedAt: z.string(),
  appVersion: z.string(),
  players: z.array(playerSchema),
  settings: z.record(z.string(), z.unknown()),
  templates: z.array(templateSchema),
  matches: z.array(matchSchema),
});

export type ExportData = z.infer<typeof exportSchema>;

interface Row {
  [column: string]: unknown;
}

/** Everything worth keeping as one JSON document (PLAN.md §6 no. 6). */
export function exportAll(db: Database, appVersion: string, now: Date): ExportData {
  const players = (
    db.prepare('SELECT * FROM players ORDER BY created_at, rowid').all() as Row[]
  ).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    callName: r.call_name as string,
    color: r.color as string,
    walkonSound: (r.walkon_sound as string | null) ?? null,
    createdAt: r.created_at as string,
    archivedAt: (r.archived_at as string | null) ?? null,
  }));
  const settings: Record<string, unknown> = {};
  for (const r of db.prepare('SELECT key, value_json FROM settings').all() as Row[]) {
    settings[r.key as string] = JSON.parse(r.value_json as string);
  }
  const templates = (db.prepare('SELECT * FROM game_templates ORDER BY name').all() as Row[]).map(
    (r) => ({
      id: r.id as string,
      name: r.name as string,
      config: x01ConfigSchema.parse(JSON.parse(r.config_json as string)),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    }),
  );
  const matches = (
    db.prepare('SELECT * FROM matches ORDER BY started_at, rowid').all() as Row[]
  ).map((m) => ({
    id: m.id as string,
    mode: m.mode as string,
    config: x01ConfigSchema.parse(JSON.parse(m.config_json as string)),
    status: m.status as 'running' | 'finished' | 'aborted',
    startedAt: m.started_at as string,
    endedAt: (m.ended_at as string | null) ?? null,
    appVersion: m.app_version as string,
    players: (
      db.prepare('SELECT * FROM match_players WHERE match_id = ? ORDER BY seat').all(m.id) as Row[]
    ).map((p) => ({
      playerId: p.player_id as string,
      seat: p.seat as number,
      teamId: (p.team_id as string | null) ?? null,
      finalRank: (p.final_rank as number | null) ?? null,
    })),
    events: (
      db.prepare('SELECT * FROM match_events WHERE match_id = ? ORDER BY seq').all(m.id) as Row[]
    ).map((e) => ({
      seq: e.seq as number,
      type: e.type as string,
      payload: JSON.parse(e.payload_json as string) as Record<string, unknown>,
      createdAt: e.created_at as string,
    })),
  }));
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    appVersion,
    players,
    settings,
    templates,
    matches,
  };
}

export interface ImportReport {
  playersAdded: number;
  playersSkipped: number;
  matchesAdded: number;
  matchesSkipped: number;
  templatesAdded: number;
  templatesSkipped: number;
  settingsAdded: number;
  settingsSkipped: number;
}

export class ImportError extends Error {}

/**
 * Adds what is missing and never overwrites (PLAN.md §6 no. 6): an existing player, match,
 * template or setting is left exactly as it is. A match that was still running in the export
 * comes in as aborted, so it does not take over the running game.
 */
export function importAll(db: Database, raw: unknown): ImportReport {
  const parsed = exportSchema.safeParse(raw);
  if (!parsed.success) throw new ImportError('Das ist keine gültige Willy-Pally-Exportdatei.');
  const data = parsed.data;
  if (data.version > EXPORT_VERSION) {
    throw new ImportError(
      `Die Datei stammt aus einer neueren Version (Format ${data.version}). Bitte Willy Pally aktualisieren.`,
    );
  }

  // Check everything first, so a bad file changes nothing.
  const events = new Map<string, GameEvent[]>();
  const knownPlayers = new Set(data.players.map((p) => p.id));
  for (const match of data.matches) {
    for (const p of match.players) {
      if (!knownPlayers.has(p.playerId)) {
        throw new ImportError(`Spiel ${match.id} verweist auf einen unbekannten Spieler.`);
      }
    }
    const list: GameEvent[] = [];
    for (const e of match.events) {
      const event = gameEventSchema.safeParse({
        ...e.payload,
        type: e.type,
        seq: e.seq,
        createdAt: e.createdAt,
      });
      if (!event.success) {
        throw new ImportError(`Ereignis ${e.seq} (${e.type}) von Spiel ${match.id} ist ungültig.`);
      }
      list.push(event.data);
    }
    events.set(match.id, list);
  }
  for (const [key, value] of Object.entries(data.settings)) {
    const problem = checkSetting(key, value);
    if (problem) throw new ImportError(problem);
  }

  const report: ImportReport = {
    playersAdded: 0,
    playersSkipped: 0,
    matchesAdded: 0,
    matchesSkipped: 0,
    templatesAdded: 0,
    templatesSkipped: 0,
    settingsAdded: 0,
    settingsSkipped: 0,
  };
  db.transaction(() => {
    const hasPlayer = db.prepare('SELECT 1 FROM players WHERE id = ?');
    const addPlayer = db.prepare(
      `INSERT INTO players (id, name, call_name, color, walkon_sound, created_at, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of data.players) {
      if (hasPlayer.get(p.id)) {
        report.playersSkipped += 1;
        continue;
      }
      addPlayer.run(p.id, p.name, p.callName, p.color, p.walkonSound, p.createdAt, p.archivedAt);
      report.playersAdded += 1;
    }

    const hasSetting = db.prepare('SELECT 1 FROM settings WHERE key = ?');
    const addSetting = db.prepare(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)',
    );
    for (const [key, value] of Object.entries(data.settings)) {
      if (hasSetting.get(key)) {
        report.settingsSkipped += 1;
        continue;
      }
      addSetting.run(key, JSON.stringify(value), data.exportedAt);
      report.settingsAdded += 1;
    }

    const hasTemplate = db.prepare('SELECT 1 FROM game_templates WHERE id = ? OR name = ?');
    const addTemplate = db.prepare(
      'INSERT INTO game_templates (id, name, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    );
    for (const t of data.templates) {
      if (hasTemplate.get(t.id, t.name)) {
        report.templatesSkipped += 1;
        continue;
      }
      addTemplate.run(t.id, t.name, JSON.stringify(t.config), t.createdAt, t.updatedAt);
      report.templatesAdded += 1;
    }

    const hasMatch = db.prepare('SELECT 1 FROM matches WHERE id = ?');
    const addMatch = db.prepare(
      `INSERT INTO matches (id, mode, config_json, status, started_at, ended_at, app_version)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const addSeat = db.prepare(
      'INSERT INTO match_players (match_id, player_id, seat, team_id, final_rank) VALUES (?, ?, ?, ?, ?)',
    );
    const addEvent = db.prepare(
      'INSERT INTO match_events (match_id, seq, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    for (const m of data.matches) {
      if (hasMatch.get(m.id)) {
        report.matchesSkipped += 1;
        continue;
      }
      const running = m.status === 'running';
      addMatch.run(
        m.id,
        m.mode,
        JSON.stringify(m.config),
        running ? 'aborted' : m.status,
        m.startedAt,
        running ? data.exportedAt : m.endedAt,
        m.appVersion,
      );
      for (const p of m.players) addSeat.run(m.id, p.playerId, p.seat, p.teamId, p.finalRank);
      for (const e of m.events)
        addEvent.run(m.id, e.seq, e.type, JSON.stringify(e.payload), e.createdAt);
      const list = events.get(m.id) ?? [];
      if (list.length > 0) projectDarts(db, m.id, reduce(list));
      report.matchesAdded += 1;
    }
  })();
  return report;
}
