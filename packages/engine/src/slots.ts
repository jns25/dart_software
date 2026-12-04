import { findCheckout, suggestSetup } from './checkout';
import type { SetupSuggestion } from './checkout';
import type { MatchState, PlayerLegState, TurnRecord } from './state';
import type { Segment } from './segment';

export type CheckoutSlot =
  | { kind: 'thrown'; segment: Segment }
  | { kind: 'suggested'; segment: Segment }
  | { kind: 'empty' };

export interface CheckoutDisplay {
  /** Always exactly three slots: thrown darts, then the suggested finish, then empty ones. */
  slots: CheckoutSlot[];
  /** The full suggested finish for the remaining darts (null if none is possible). */
  checkout: Segment[] | null;
  /** Setup dart to throw when no finish is possible with the darts left. */
  setup: SetupSuggestion | null;
}

/**
 * Data for the checkout bar (PLAN.md §3.5): the darts thrown so far plus, recalculated after every
 * dart, the finish still possible with the remaining darts of the turn.
 */
export function checkoutDisplay(
  state: MatchState,
  preferredDoubles?: readonly number[],
): CheckoutDisplay {
  // A match always has at least one turn (the first leg starts with MatchCreated).
  const turn = state.turns[state.turns.length - 1] as TurnRecord;
  const slots: CheckoutSlot[] = turn.darts.map((dart) => ({
    kind: 'thrown',
    segment: dart.segment,
  }));

  let checkout: Segment[] | null = null;
  let setup: SetupSuggestion | null = null;
  if (state.phase === 'throwing') {
    const lp = state.legPlayers[turn.playerId] as PlayerLegState;
    const query = {
      remaining: lp.remaining,
      dartsLeft: 3 - turn.darts.length,
      outRule: state.config.outRule,
      inRule: state.config.inRule,
      opened: lp.opened,
      preferredDoubles,
    };
    checkout = findCheckout(query);
    if (checkout) {
      for (const segment of checkout) slots.push({ kind: 'suggested', segment });
    } else {
      setup = suggestSetup(query);
    }
  }
  while (slots.length < 3) slots.push({ kind: 'empty' });
  return { slots: slots.slice(0, 3), checkout, setup };
}
