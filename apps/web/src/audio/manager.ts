import { z } from 'zod';
import { isSoundEvent, SOUND_EVENTS } from './events';
import type { SoundEvent } from './events';
import { STANDARD_SYNTHS } from './synth';
import type { SynthFn } from './synth';

export const STANDARD_PACK_ID = 'standard';

type Source = { kind: 'synth'; play: SynthFn } | { kind: 'buffer'; buffer: AudioBuffer };

export interface SoundPack {
  id: string;
  name: string;
  sources: Partial<Record<SoundEvent, Source[]>>;
}

export const STANDARD_PACK: SoundPack = {
  id: STANDARD_PACK_ID,
  name: 'Standard',
  sources: Object.fromEntries(
    SOUND_EVENTS.map((event) => [event, [{ kind: 'synth', play: STANDARD_SYNTHS[event] }]]),
  ),
};

/** `manifest.json` of a pack folder: which files to play for which event (one is picked at random). */
export const manifestSchema = z.object({
  name: z.string().optional(),
  events: z.record(z.string(), z.array(z.string()).min(1)),
});

export interface AudioSettings {
  muted: boolean;
  /** 0 to 1. */
  effectsVolume: number;
}

/**
 * Plays the sound events. The browser only allows sound after a click or key press, so the audio
 * context starts on the first one (`unlock`); events before that are skipped silently.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private pack: SoundPack = STANDARD_PACK;
  private settings: AudioSettings = { muted: false, effectsVolume: 0.8 };
  private ducked = false;

  /** The context, created on first use. */
  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === 'undefined') return null;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.effects = this.ctx.createGain();
    this.effects.connect(this.master).connect(this.ctx.destination);
    this.applyGains();
    return this.ctx;
  }

  /** Call from a click or key handler. */
  unlock(): void {
    const ctx = this.context();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  }

  configure(settings: AudioSettings): void {
    this.settings = settings;
    this.applyGains();
  }

  /** Effects get quieter while the announcer speaks. */
  duck(active: boolean): void {
    this.ducked = active;
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.master || !this.effects || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.muted ? 0 : 1, now, 0.02);
    const level = this.settings.effectsVolume * (this.ducked ? 0.35 : 1);
    this.effects.gain.setTargetAtTime(level, now, 0.05);
  }

  setPack(pack: SoundPack): void {
    this.pack = pack;
  }

  get packId(): string {
    return this.pack.id;
  }

  /** Plays the sound for `event` after `delayMs`. Events a pack does not cover use the standard one. */
  play(event: SoundEvent, delayMs = 0): void {
    const ctx = this.context();
    if (!ctx || !this.effects || ctx.state !== 'running') return;
    const options = this.pack.sources[event] ?? STANDARD_PACK.sources[event];
    if (!options || options.length === 0) return;
    const source = options[Math.floor(Math.random() * options.length)] as Source;
    const when = ctx.currentTime + delayMs / 1000;
    if (source.kind === 'synth') {
      source.play(ctx, this.effects, when);
    } else {
      const node = ctx.createBufferSource();
      node.buffer = source.buffer;
      node.connect(this.effects);
      node.start(when);
    }
  }

  /** Loads a pack folder served by the server (`/sounds/<id>/manifest.json`). */
  async loadPack(id: string): Promise<SoundPack> {
    if (id === STANDARD_PACK_ID) return STANDARD_PACK;
    const ctx = this.context();
    if (!ctx) throw new Error('Kein Audio verfügbar');
    const base = `/sounds/${encodeURIComponent(id)}/`;
    const response = await fetch(`${base}manifest.json`);
    if (!response.ok) throw new Error(`Sound-Pack „${id}“ nicht gefunden`);
    const manifest = manifestSchema.parse(await response.json());
    const sources: SoundPack['sources'] = {};
    for (const [name, files] of Object.entries(manifest.events)) {
      if (!isSoundEvent(name)) {
        console.warn(`Sound-Pack „${id}“: unbekanntes Ereignis „${name}“ wird ignoriert`);
        continue;
      }
      const buffers = await Promise.all(
        files.map(async (file) => {
          const data = await fetch(base + file.split('/').map(encodeURIComponent).join('/'));
          if (!data.ok) throw new Error(`Datei „${file}“ fehlt im Pack „${id}“`);
          return ctx.decodeAudioData(await data.arrayBuffer());
        }),
      );
      sources[name] = buffers.map((buffer) => ({ kind: 'buffer', buffer }));
    }
    return { id, name: manifest.name ?? id, sources };
  }
}

export const audio = new AudioManager();
