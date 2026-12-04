import type { CheckoutDisplay } from '@willy-pally/engine';
import { dartLabel } from '../lib/format';
import styles from './CheckoutBar.module.css';

interface CheckoutBarProps {
  display: CheckoutDisplay | null;
}

/**
 * Three slots (PLAN.md §3.5): thrown darts are filled, the suggested finish is dashed, the rest
 * stays empty. When no finish is possible, a setup dart is suggested instead.
 */
export function CheckoutBar({ display }: CheckoutBarProps) {
  if (!display) return <div className={styles.bar} />;
  const { slots, setup, checkout } = display;
  return (
    <div className={styles.bar} data-testid="checkout-bar">
      <ol className={styles.slots} aria-label="Würfe und Checkout-Vorschlag">
        {slots.map((slot, index) => (
          <li
            key={index}
            className={`${styles.slot} ${styles[slot.kind]}`}
            data-kind={slot.kind}
            aria-label={
              slot.kind === 'thrown'
                ? `Geworfen ${dartLabel(slot.segment)}`
                : slot.kind === 'suggested'
                  ? `Vorschlag ${dartLabel(slot.segment)}`
                  : 'Frei'
            }
          >
            {slot.kind === 'empty' ? '' : dartLabel(slot.segment)}
          </li>
        ))}
      </ol>
      {!checkout && setup && (
        <p className={styles.setup} data-testid="setup-hint">
          Setup: <strong>{dartLabel(setup.segment)}</strong>, Rest {setup.leave} (
          {setup.checkout.map(dartLabel).join(' ')})
        </p>
      )}
    </div>
  );
}
