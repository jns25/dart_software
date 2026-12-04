/** Everything the game can make a sound for (PLAN.md §3.8). */
export const SOUND_EVENTS = [
  'hitSingle',
  'hitDouble',
  'hitTriple',
  'hitOuterBull',
  'hitBull',
  'miss',
  'bust',
  'ton',
  'ton40',
  'oneEighty',
  'oneEightyCheer',
  'checkout',
  'legWon',
  'matchWon',
  'nextPlayer',
] as const;

export type SoundEvent = (typeof SOUND_EVENTS)[number];

export const SOUND_LABELS: Record<SoundEvent, string> = {
  hitSingle: 'Single',
  hitDouble: 'Double',
  hitTriple: 'Triple',
  hitOuterBull: '25',
  hitBull: 'Bull',
  miss: 'Daneben',
  bust: 'Überworfen',
  ton: '100 und mehr',
  ton40: '140 und mehr',
  oneEighty: '180',
  oneEightyCheer: '180: Jubel',
  checkout: 'Checkout',
  legWon: 'Leg gewonnen',
  matchWon: 'Spiel gewonnen',
  nextPlayer: 'Spielerwechsel',
};

export function isSoundEvent(value: string): value is SoundEvent {
  return (SOUND_EVENTS as readonly string[]).includes(value);
}
