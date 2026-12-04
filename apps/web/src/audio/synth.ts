import type { SoundEvent } from './events';

/** Plays one sound into `out`, starting `when` seconds on the context clock. */
export type SynthFn = (ctx: BaseAudioContext, out: AudioNode, when: number) => void;

interface ToneOptions {
  freq: number;
  freqEnd?: number;
  type?: OscillatorType;
  at?: number;
  dur: number;
  gain: number;
  attack?: number;
}

const FLOOR = 0.0001;

function tone(ctx: BaseAudioContext, out: AudioNode, when: number, o: ToneOptions): void {
  const start = when + (o.at ?? 0);
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, start);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, start + o.dur);
  amp.gain.setValueAtTime(FLOOR, start);
  amp.gain.linearRampToValueAtTime(o.gain, start + (o.attack ?? 0.005));
  amp.gain.exponentialRampToValueAtTime(FLOOR, start + o.dur);
  osc.connect(amp).connect(out);
  osc.start(start);
  osc.stop(start + o.dur + 0.02);
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

interface NoiseOptions {
  at?: number;
  dur: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
}

function noise(ctx: BaseAudioContext, out: AudioNode, when: number, o: NoiseOptions): void {
  const start = when + (o.at ?? 0);
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = o.filter;
  filter.Q.value = o.q ?? 1;
  filter.frequency.setValueAtTime(o.freq, start);
  if (o.freqEnd) filter.frequency.exponentialRampToValueAtTime(o.freqEnd, start + o.dur);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(o.gain, start);
  amp.gain.exponentialRampToValueAtTime(FLOOR, start + o.dur);
  source.connect(filter).connect(amp).connect(out);
  source.start(start);
  source.stop(start + o.dur + 0.02);
}

/** The dull knock of a dart in the board; every hit starts with it. */
function thud(ctx: BaseAudioContext, out: AudioNode, when: number, strength = 1): void {
  tone(ctx, out, when, { freq: 190, freqEnd: 70, dur: 0.13, gain: 0.55 * strength });
  noise(ctx, out, when, { dur: 0.05, gain: 0.3 * strength, filter: 'lowpass', freq: 1100 });
}

function arpeggio(
  ctx: BaseAudioContext,
  out: AudioNode,
  when: number,
  notes: number[],
  step: number,
  hold: number,
  gain = 0.22,
): void {
  notes.forEach((freq, i) => {
    const last = i === notes.length - 1;
    tone(ctx, out, when, {
      freq,
      type: 'triangle',
      at: i * step,
      dur: last ? hold : step * 1.6,
      gain,
    });
  });
}

// Note frequencies (Hz) for the fanfares.
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const C6 = 1046.5;
const E6 = 1318.5;

/** The built-in pack: every sound is synthesised, so the game has sound without any files. */
export const STANDARD_SYNTHS: Record<SoundEvent, SynthFn> = {
  hitSingle: (ctx, out, t) => thud(ctx, out, t),

  hitDouble: (ctx, out, t) => {
    thud(ctx, out, t);
    tone(ctx, out, t, { freq: 520, type: 'triangle', dur: 0.22, gain: 0.16, at: 0.02 });
  },

  hitTriple: (ctx, out, t) => {
    thud(ctx, out, t, 1.1);
    tone(ctx, out, t, { freq: 660, type: 'triangle', dur: 0.2, gain: 0.17, at: 0.02 });
    tone(ctx, out, t, { freq: 990, type: 'triangle', dur: 0.26, gain: 0.15, at: 0.08 });
  },

  hitOuterBull: (ctx, out, t) => {
    thud(ctx, out, t, 0.8);
    tone(ctx, out, t, { freq: 440, dur: 0.45, gain: 0.2, at: 0.02 });
    tone(ctx, out, t, { freq: 660, dur: 0.4, gain: 0.12, at: 0.02 });
  },

  hitBull: (ctx, out, t) => {
    thud(ctx, out, t, 0.9);
    for (const [i, freq] of [C5, G5, C6].entries()) {
      tone(ctx, out, t, { freq, dur: 0.8 - i * 0.1, gain: 0.18, at: 0.02 });
    }
  },

  miss: (ctx, out, t) => {
    noise(ctx, out, t, {
      dur: 0.26,
      gain: 0.2,
      filter: 'bandpass',
      freq: 2200,
      freqEnd: 350,
      q: 0.8,
    });
  },

  bust: (ctx, out, t) => {
    tone(ctx, out, t, { freq: 220, freqEnd: 90, type: 'sawtooth', dur: 0.55, gain: 0.22 });
    tone(ctx, out, t, { freq: 228, freqEnd: 94, type: 'sawtooth', dur: 0.55, gain: 0.18 });
  },

  ton: (ctx, out, t) => arpeggio(ctx, out, t, [C5, E5], 0.1, 0.35),
  ton40: (ctx, out, t) => arpeggio(ctx, out, t, [C5, E5, G5], 0.1, 0.45),

  oneEighty: (ctx, out, t) => {
    arpeggio(ctx, out, t, [C5, E5, G5, C6, E6], 0.08, 1.1, 0.24);
    noise(ctx, out, t, { at: 0.3, dur: 0.9, gain: 0.07, filter: 'highpass', freq: 5000 });
  },

  // Extra effect for three triple 20s: a crowd roar swelling up, a rising horn and a bright sparkle.
  oneEightyCheer: (ctx, out, t) => {
    noise(ctx, out, t, {
      dur: 1.9,
      gain: 0.2,
      filter: 'bandpass',
      freq: 700,
      freqEnd: 1700,
      q: 0.7,
    });
    noise(ctx, out, t, { at: 0.35, dur: 1.4, gain: 0.1, filter: 'bandpass', freq: 2400, q: 0.5 });
    tone(ctx, out, t, {
      freq: 196,
      freqEnd: 392,
      type: 'sawtooth',
      dur: 0.9,
      gain: 0.07,
      attack: 0.25,
    });
    tone(ctx, out, t, {
      freq: 294,
      freqEnd: 588,
      type: 'sawtooth',
      dur: 0.9,
      gain: 0.05,
      attack: 0.25,
    });
    arpeggio(ctx, out, t, [E6, C6 * 1.5, E6 * 1.5], 0.07, 0.9, 0.09);
  },

  checkout: (ctx, out, t) => {
    arpeggio(ctx, out, t, [G5 / 2, C5, E5, G5], 0.09, 0.9, 0.24);
  },

  legWon: (ctx, out, t) => {
    arpeggio(ctx, out, t, [C5, C5, C5, E5, G5], 0.14, 0.9, 0.24);
  },

  matchWon: (ctx, out, t) => {
    arpeggio(ctx, out, t, [C5, E5, G5, C6, G5, C6, E6, C6 * 1.5], 0.16, 1.6, 0.26);
    noise(ctx, out, t, { at: 0.8, dur: 1.4, gain: 0.08, filter: 'highpass', freq: 4500 });
  },

  nextPlayer: (ctx, out, t) => {
    tone(ctx, out, t, { freq: 660, dur: 0.1, gain: 0.14 });
    tone(ctx, out, t, { freq: 880, dur: 0.14, gain: 0.14, at: 0.1 });
  },
};
