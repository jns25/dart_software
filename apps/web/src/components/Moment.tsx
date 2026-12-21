import type { TurnRecord } from '@willy-pally/engine';
import { momentOf } from '../lib/moments';
import styles from './Moment.module.css';

/** A short flash over the playing field for a 180 or a high finish. Plays once per turn. */
export function Moment({ turn }: { turn: TurnRecord }) {
  const moment = momentOf(turn);
  if (!moment) return null;
  return (
    <div
      key={`${turn.index}-${moment.text}`}
      className={styles.moment}
      data-testid="moment"
      aria-hidden="true"
    >
      <span>{moment.text}</span>
    </div>
  );
}
