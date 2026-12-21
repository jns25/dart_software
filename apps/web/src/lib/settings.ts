import { x01ConfigSchema } from '@willy-pally/engine';
import type { X01Config } from '@willy-pally/engine';
import { create } from 'zustand';
import { DEFAULT_SPEECH, parseSpeechSettings } from './speech-settings';
import type { SpeechSettings } from './speech-settings';

const KEY = 'willy-pally.settings.v1';

export interface Settings {
  markColor: string;
  theme: 'dark' | 'light';
  /** Text size multiplier for viewing from a distance. */
  scale: number;
  lastConfig: X01Config;
  /** Player ids of the last match in throwing order. */
  lastLineup: string[];
  simulatorOpen: boolean;
  /** All sound off. */
  soundMuted: boolean;
  /** Volume of the effects, 0 to 1. */
  effectsVolume: number;
  /** Folder name of the sound pack; `standard` is the built-in one. */
  soundPack: string;
  /** Ask GitHub for a newer version when the program starts. */
  updateCheck: boolean;
  /** Announcer: voice, volume, which announcements and their wording. */
  speech: SpeechSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  markColor: '#f6c744',
  theme: 'dark',
  scale: 1,
  lastConfig: x01ConfigSchema.parse({}),
  lastLineup: [],
  simulatorOpen: true,
  soundMuted: false,
  effectsVolume: 0.8,
  soundPack: 'standard',
  updateCheck: true,
  speech: DEFAULT_SPEECH,
};

/** Merges stored values key by key: unknown keys stay out, missing ones get the default. */
export function mergeSettings(raw: unknown): Settings {
  const stored = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const config = x01ConfigSchema.safeParse(stored.lastConfig);
  return {
    markColor:
      typeof stored.markColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(stored.markColor)
        ? stored.markColor
        : DEFAULT_SETTINGS.markColor,
    theme: stored.theme === 'light' ? 'light' : 'dark',
    scale:
      typeof stored.scale === 'number' && stored.scale >= 0.8 && stored.scale <= 2
        ? stored.scale
        : DEFAULT_SETTINGS.scale,
    lastConfig: config.success ? config.data : DEFAULT_SETTINGS.lastConfig,
    lastLineup: Array.isArray(stored.lastLineup)
      ? stored.lastLineup.filter((id): id is string => typeof id === 'string')
      : [],
    simulatorOpen: typeof stored.simulatorOpen === 'boolean' ? stored.simulatorOpen : true,
    soundMuted: typeof stored.soundMuted === 'boolean' ? stored.soundMuted : false,
    effectsVolume:
      typeof stored.effectsVolume === 'number' &&
      stored.effectsVolume >= 0 &&
      stored.effectsVolume <= 1
        ? stored.effectsVolume
        : DEFAULT_SETTINGS.effectsVolume,
    soundPack:
      typeof stored.soundPack === 'string' && stored.soundPack.length > 0
        ? stored.soundPack
        : DEFAULT_SETTINGS.soundPack,
    updateCheck: typeof stored.updateCheck === 'boolean' ? stored.updateCheck : true,
    speech: parseSpeechSettings(stored.speech),
  };
}

function load(): Settings {
  try {
    return mergeSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsStore extends Settings {
  update(patch: Partial<Settings>): void;
}

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

function valuesOf(state: Settings): Settings {
  return Object.fromEntries(KEYS.map((key) => [key, state[key]])) as unknown as Settings;
}

function saveLocal(values: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(values));
  } catch {
    /* storage full or blocked: settings just won't persist */
  }
}

// Changes go to the server a moment later and together, so a volume slider sends one request.
let pending: Partial<Settings> = {};
let timer: ReturnType<typeof setTimeout> | undefined;

function pushToServer(patch: Partial<Settings>): void {
  pending = { ...pending, ...patch };
  clearTimeout(timer);
  timer = setTimeout(() => {
    const body = pending;
    pending = {};
    void sendToServer(body);
  }, 400);
}

async function sendToServer(body: Partial<Settings>): Promise<void> {
  try {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    /* offline or read-only: the browser copy still holds the value */
  }
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  update(patch) {
    set(patch);
    saveLocal(valuesOf(get()));
    pushToServer(patch);
  },
}));

/**
 * Takes over what the server has stored (it is the shared copy for all devices) and hands it
 * what only this browser knows, e.g. after an update from the browser-only version.
 */
export async function syncSettingsFromServer(): Promise<void> {
  let remote: Record<string, unknown>;
  try {
    const response = await fetch('/api/settings');
    if (!response.ok) return;
    remote = (await response.json()) as Record<string, unknown>;
  } catch {
    return;
  }
  const local = valuesOf(useSettings.getState());
  const merged = mergeSettings({ ...local, ...remote });
  useSettings.setState(merged);
  saveLocal(merged);
  // Anything set here but missing there is sent once; plain defaults need no entry.
  const missing = Object.fromEntries(
    KEYS.filter(
      (key) =>
        !(key in remote) && JSON.stringify(merged[key]) !== JSON.stringify(DEFAULT_SETTINGS[key]),
    ).map((key) => [key, merged[key]]),
  );
  if (Object.keys(missing).length > 0) await sendToServer(missing as Partial<Settings>);
}
