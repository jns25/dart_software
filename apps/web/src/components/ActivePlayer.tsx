import type { CheckoutDisplay, MatchState, TurnRecord } from '@willy-pally/engine';
import { dartLabel, dartPoints } from '../lib/format';
import { RollingNumber } from './RollingNumber';
import styles from './ActivePlayer.module.css';

interface ActivePlayerProps {
  state: MatchState;
  /** The current turn (last entry of `state.turns`). */
  turn: TurnRecord;
  /** Finish still possible with the darts left; shown as ghost darts in the empty slots. */
  checkout: CheckoutDisplay | null;
  /** Slot 0–2 was clicked: edit the dart there, or add one if the slot is empty. */
  onSlot: (index: number) => void;
}

function statusOf(state: MatchState, turn: TurnRecord): { text: string; tone: string } | null {
  if (state.phase === 'finished') return null;
  if (turn.endReason === 'bust') return { text: 'Überworfen', tone: 'bad' };
  if (turn.endReason === 'checkout') return { text: 'Checkout', tone: 'good' };
  if (state.phase === 'awaiting-takeout') return { text: 'Darts ziehen', tone: 'info' };
  return null;
}

/** The big name and score of whoever is throwing, their darts so far and what happened. */
export function ActivePlayer({ state, turn, checkout, onSlot }: ActivePlayerProps) {
  const player = state.players.find((p) => p.id === turn.playerId);
  const remaining = state.legPlayers[turn.playerId]?.remaining ?? state.config.startScore;
  const sum = turn.darts.reduce((total, dart) => total + dart.scored, 0);
  const status = statusOf(state, turn);
  const lastLegNo = state.legNo;

  return (
    <section className={styles.panel} aria-label="Aktueller Spieler">
      <p className={styles.legline} data-testid="legline">
        Leg {lastLegNo}
        {state.config.setsToWin !== null && ` · Satz ${state.setNo}`}
        {' · '}
        {state.config.startScore}
        {state.config.outRule === 'double' && ' Double Out'}
        {state.config.outRule === 'master' && ' Master Out'}
        {state.config.inRule === 'double' && ', Double In'}
        {state.config.inRule === 'master' && ', Master In'}
      </p>
      <h1 key={turn.playerId} className={styles.name} data-testid="active-name">
        {player?.name ?? '–'}
      </h1>
      <div
        className={`${styles.score} ${turn.endReason === 'bust' ? styles.bustShake : ''}`}
        data-bust={turn.endReason === 'bust'}
        data-testid="active-remaining"
      >
        <RollingNumber key={turn.playerId} value={remaining} />
      </div>
      <span className={styles.srOnly} aria-live="polite">
        {remaining}
      </span>

      <ol className={styles.darts} aria-label="Würfe dieser Aufnahme">
        {[0, 1, 2].map((index) => {
          const dart = turn.darts[index];
          const next = index === turn.darts.length;
          const planned = dart ? undefined : checkout?.slots[index];
          const hint = planned?.kind === 'suggested' ? planned.segment : null;
          return (
            <li key={index}>
              <button
                type="button"
                className={`${styles.slot} ${dart ? styles.filled : ''} ${
                  dart?.bust ? styles.bust : ''
                } ${hint ? styles.hint : ''}`}
                onClick={() => onSlot(index)}
                disabled={!dart && !next}
                aria-label={
                  dart
                    ? `Dart ${index + 1}: ${dartLabel(dart.segment)}, korrigieren`
                    : hint
                      ? `Dart ${index + 1}: ${dartLabel(hint)} wäre der Checkout, eintragen`
                      : `Dart ${index + 1} eintragen`
                }
                data-testid="dart-slot"
                data-hint={hint ? dartLabel(hint) : undefined}
              >
                <span className={styles.slotNo}>{index + 1}</span>
                <span className={styles.slotValue}>
                  {dart ? dartLabel(dart.segment) : hint ? dartLabel(hint) : ''}
                </span>
                {dart && !dart.counted ? null : (
                  <span className={styles.slotPoints}>
                    {dart ? dart.points : hint ? dartPoints(hint) : ''}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      <div className={styles.footer}>
        <span className={styles.sum} data-testid="turn-sum">
          Aufnahme <strong>{turn.endReason === 'bust' ? 0 : sum}</strong>
        </span>
        {status && (
          <span
            className={`${styles.status} ${styles[status.tone as 'bad' | 'good' | 'info']}`}
            data-testid="turn-status"
          >
            {status.text}
          </span>
        )}
      </div>
      {turn.extraDarts.length > 0 && (
        <p className={styles.extra}>
          Zusätzliche Darts nach der Aufnahme:{' '}
          {turn.extraDarts.map((d) => dartLabel(d.segment)).join(' ')} (zählen nicht)
        </p>
      )}
    </section>
  );
}
