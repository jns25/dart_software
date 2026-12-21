import { randomUUID } from 'node:crypto';
import { x01ConfigSchema } from '@willy-pally/engine';
import type { X01Config } from '@willy-pally/engine';
import { z } from 'zod';

/** Largest single setting value we store (the announcer wording is the biggest one). */
export const MAX_SETTING_BYTES = 64 * 1024;

const KEY = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/;

/**
 * Known keys get their own schema (PLAN.md §6 no. 4). Unknown keys are kept as they are, so a
 * newer version's settings survive a round trip through an older one.
 */
const KNOWN: Record<string, z.ZodType> = {
  markColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  theme: z.enum(['dark', 'light']),
  scale: z.number().min(0.8).max(2),
  lastConfig: x01ConfigSchema,
  lastLineup: z.array(z.string()),
  simulatorOpen: z.boolean(),
  soundMuted: z.boolean(),
  updateCheck: z.boolean(),
  effectsVolume: z.number().min(0).max(1),
  soundPack: z.string().min(1).max(100),
  // The browser validates the wording itself; the server only makes sure it is a plain object.
  speech: z.record(z.string(), z.unknown()),
};

/** Returns an error text for one setting, or null when the value is acceptable. */
export function checkSetting(key: string, value: unknown): string | null {
  if (!KEY.test(key)) return `Ungültiger Schlüssel „${key}“`;
  const json = JSON.stringify(value);
  if (json === undefined || json.length > MAX_SETTING_BYTES) {
    return `Wert für „${key}“ ist leer oder zu groß`;
  }
  const schema = KNOWN[key];
  if (schema && !schema.safeParse(value).success) return `Ungültiger Wert für „${key}“`;
  return null;
}

/** Settings as key → JSON value. */
export interface SettingsRepository {
  all(): Record<string, unknown>;
  /** Writes several keys at once (all or none). */
  setMany(values: Record<string, unknown>): void;
  /** Back to the defaults: forgets every stored value. */
  clear(): void;
}

export class MemorySettingsRepository implements SettingsRepository {
  private values = new Map<string, unknown>();
  all(): Record<string, unknown> {
    return Object.fromEntries(this.values);
  }
  setMany(values: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(values)) this.values.set(key, value);
  }
  clear(): void {
    this.values.clear();
  }
}

export interface GameTemplate {
  id: string;
  name: string;
  config: X01Config;
  createdAt: string;
  updatedAt: string;
}

export const templateInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  config: x01ConfigSchema,
});

export interface TemplateRepository {
  all(): GameTemplate[];
  /** Creates the template, or replaces the config of the one with this name. */
  save(name: string, config: X01Config): GameTemplate;
  remove(id: string): boolean;
}

export class MemoryTemplateRepository implements TemplateRepository {
  private templates: GameTemplate[] = [];
  constructor(private readonly now: () => Date = () => new Date()) {}
  all(): GameTemplate[] {
    return [...this.templates].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  save(name: string, config: X01Config): GameTemplate {
    const at = this.now().toISOString();
    const existing = this.templates.find((t) => t.name === name);
    if (existing) {
      existing.config = config;
      existing.updatedAt = at;
      return existing;
    }
    const created: GameTemplate = { id: randomUUID(), name, config, createdAt: at, updatedAt: at };
    this.templates.push(created);
    return created;
  }
  remove(id: string): boolean {
    const before = this.templates.length;
    this.templates = this.templates.filter((t) => t.id !== id);
    return this.templates.length < before;
  }
}
