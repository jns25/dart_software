import { z } from 'zod';

/** Default wording; `{name}`, `{rest}` and `{punkte}` are replaced (numbers as German words). */
export const DEFAULT_TEMPLATES = {
  rest: '{name}, du brauchst {rest}.',
  bust: 'Überworfen!',
  legWon: 'Spiel, {name}!',
  setWon: 'Leg und Satz, {name}!',
  matchWon: 'Leg und Match, {name}!',
  next: '{name}, du bist dran.',
} as const;

export type TemplateKey = keyof typeof DEFAULT_TEMPLATES;

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  rest: 'Rest nach der Aufnahme',
  bust: 'Überworfen',
  legWon: 'Leg gewonnen',
  setWon: 'Satz gewonnen',
  matchWon: 'Spiel gewonnen',
  next: 'Nächster Spieler',
};

const flag = (fallback: boolean) => z.boolean().catch(fallback);
const text = (fallback: string) => z.string().trim().min(1).max(120).catch(fallback);
const number = (min: number, max: number, fallback: number) =>
  z.number().min(min).max(max).catch(fallback);

/** Every key has its own fallback, so one broken stored value never resets the rest. */
export const speechSettingsSchema = z.object({
  enabled: flag(true),
  /** `voiceURI` of the chosen system voice; empty = pick a German one automatically. */
  voice: z.string().catch(''),
  volume: number(0, 1, 0.9),
  rate: number(0.6, 1.6, 1),
  say: z
    .object({
      score: flag(true),
      rest: flag(true),
      bust: flag(true),
      result: flag(true),
      next: flag(false),
      darts: flag(false),
    })
    .catch({ score: true, rest: true, bust: true, result: true, next: false, darts: false }),
  templates: z
    .object({
      rest: text(DEFAULT_TEMPLATES.rest),
      bust: text(DEFAULT_TEMPLATES.bust),
      legWon: text(DEFAULT_TEMPLATES.legWon),
      setWon: text(DEFAULT_TEMPLATES.setWon),
      matchWon: text(DEFAULT_TEMPLATES.matchWon),
      next: text(DEFAULT_TEMPLATES.next),
    })
    .catch({ ...DEFAULT_TEMPLATES }),
});

export type SpeechSettings = z.infer<typeof speechSettingsSchema>;
export type SayKey = keyof SpeechSettings['say'];

export const SAY_LABELS: Record<SayKey, string> = {
  score: 'Geworfene Punkte der Aufnahme',
  rest: 'Rest nach der Aufnahme',
  bust: 'Überworfen',
  result: 'Leg, Satz und Spiel gewonnen',
  next: 'Wer als Nächstes dran ist',
  darts: 'Jeden einzelnen Dart („Triple zwanzig“)',
};

/** Parses whatever was stored; unknown or invalid parts fall back to the defaults. */
export function parseSpeechSettings(raw: unknown): SpeechSettings {
  return speechSettingsSchema.parse(typeof raw === 'object' && raw !== null ? raw : {});
}

export const DEFAULT_SPEECH: SpeechSettings = parseSpeechSettings({});
