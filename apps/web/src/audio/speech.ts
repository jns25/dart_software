import { audio } from './manager';

export interface SpeechOptions {
  /** `voiceURI` of the chosen voice, empty for automatic. */
  voice: string;
  /** 0 to 1. */
  volume: number;
  rate: number;
}

/** More waiting sentences than this means we are behind: the oldest ones are dropped. */
const MAX_QUEUE = 6;

/**
 * Picks the voice: the chosen one if it exists, else a German voice, preferring those that work
 * offline (Windows ships "Katja"/"Hedda"; the Chrome "Google" voices need the internet).
 */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  wanted: string,
): SpeechSynthesisVoice | null {
  const chosen = wanted ? voices.find((v) => v.voiceURI === wanted) : undefined;
  if (chosen) return chosen;
  const german = voices.filter((v) => v.lang.toLowerCase().startsWith('de'));
  return (
    german.find((v) => v.localService && v.lang.toLowerCase() === 'de-de') ??
    german.find((v) => v.localService) ??
    german.find((v) => v.lang.toLowerCase() === 'de-de') ??
    german[0] ??
    null
  );
}

export function germanVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === 'undefined') return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('de'));
}

/**
 * Speaks the announcements with the system voice (Web Speech API). Sentences never overlap: they
 * queue up, and the effects get quieter while the announcer talks.
 */
export class Announcer {
  private waiting = 0;
  private speaking = 0;

  get available(): boolean {
    return (
      typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  /** Queues sentences in order. */
  say(lines: readonly string[], options: SpeechOptions): void {
    if (!this.available || options.volume <= 0) return;
    for (const line of lines) {
      if (this.waiting >= MAX_QUEUE) this.cancel();
      this.speak(line, options);
    }
  }

  /** Stops talking and forgets what was waiting. */
  cancel(): void {
    if (!this.available) return;
    speechSynthesis.cancel();
    this.waiting = 0;
    this.speaking = 0;
    audio.duck(false);
  }

  private speak(text: string, options: SpeechOptions): void {
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickVoice(speechSynthesis.getVoices(), options.voice);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'de-DE';
    }
    utterance.volume = options.volume;
    utterance.rate = options.rate;
    this.waiting += 1;
    utterance.onstart = () => {
      this.speaking += 1;
      audio.duck(true);
    };
    const finish = () => {
      this.waiting = Math.max(0, this.waiting - 1);
      this.speaking = Math.max(0, this.speaking - 1);
      if (this.waiting === 0) audio.duck(false);
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    speechSynthesis.speak(utterance);
  }
}

export const announcer = new Announcer();
