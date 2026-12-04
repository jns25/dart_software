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

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  update(patch) {
    set(patch);
    const state = get();
    const values: Settings = {
      markColor: state.markColor,
      theme: state.theme,
      scale: state.scale,
      lastConfig: state.lastConfig,
      lastLineup: state.lastLineup,
      simulatorOpen: state.simulatorOpen,
      soundMuted: state.soundMuted,
      effectsVolume: state.effectsVolume,
      soundPack: state.soundPack,
      speech: state.speech,
    };
    try {
      localStorage.setItem(KEY, JSON.stringify(values));
    } catch {
      /* storage full or blocked: settings just won't persist */
    }
  },
}));
