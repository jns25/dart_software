import { randomUUID } from 'node:crypto';
import { x01ConfigSchema } from '@willy-pally/engine';
import type { X01Config } from '@willy-pally/engine';
import type { Database } from 'better-sqlite3';
import type { GameTemplate, SettingsRepository, TemplateRepository } from '../user-data';

export class SqliteSettingsRepository implements SettingsRepository {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  all(): Record<string, unknown> {
    const rows = this.db.prepare('SELECT key, value_json FROM settings').all() as {
      key: string;
      value_json: string;
    }[];
    const result: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        result[row.key] = JSON.parse(row.value_json);
      } catch {
        /* an unreadable value counts as not set; the row stays untouched */
      }
    }
    return result;
  }

  setMany(values: Record<string, unknown>): void {
    const at = this.now().toISOString();
    const upsert = this.db.prepare(
      `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    );
    this.db.transaction(() => {
      for (const [key, value] of Object.entries(values)) upsert.run(key, JSON.stringify(value), at);
    })();
  }

  clear(): void {
    this.db.prepare('DELETE FROM settings').run();
  }
}

interface TemplateRow {
  id: string;
  name: string;
  config_json: string;
  created_at: string;
  updated_at: string;
}

function toTemplate(row: TemplateRow): GameTemplate {
  return {
    id: row.id,
    name: row.name,
    // A template saved by a newer version may carry fields we do not know; fall back to defaults.
    config: x01ConfigSchema.catch(x01ConfigSchema.parse({})).parse(JSON.parse(row.config_json)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteTemplateRepository implements TemplateRepository {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  all(): GameTemplate[] {
    const rows = this.db
      .prepare('SELECT * FROM game_templates ORDER BY name COLLATE NOCASE')
      .all() as TemplateRow[];
    return rows.map(toTemplate);
  }

  save(name: string, config: X01Config): GameTemplate {
    const at = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO game_templates (id, name, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`,
      )
      .run(randomUUID(), name, JSON.stringify(config), at, at);
    return toTemplate(
      this.db.prepare('SELECT * FROM game_templates WHERE name = ?').get(name) as TemplateRow,
    );
  }

  remove(id: string): boolean {
    return this.db.prepare('DELETE FROM game_templates WHERE id = ?').run(id).changes > 0;
  }
}
