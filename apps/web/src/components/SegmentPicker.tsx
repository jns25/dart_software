import { BULL, MISS, SINGLE_BULL, double, single, triple } from '@willy-pally/engine';
import type { Segment } from '@willy-pally/engine';
import { useState } from 'react';
import { dartName } from '../lib/format';
import { Modal } from './Modal';
import styles from './SegmentPicker.module.css';
import ui from './ui.module.css';

interface SegmentPickerProps {
  title: string;
  current?: Segment;
  /** Offered only when a dart already exists in this slot. */
  onRemove?: () => void;
  onPick: (segment: Segment) => void;
  onClose: () => void;
}

type Multiplier = 'S' | 'D' | 'T';

const MAKE = { S: single, D: double, T: triple } as const;
const MULTIPLIER_LABEL: Record<Multiplier, string> = { S: 'Single', D: 'Double', T: 'Triple' };
const SECTORS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Manual entry/correction: pick Single/Double/Triple, then the number; 25, Bull and Miss on top. */
export function SegmentPicker({ title, current, onRemove, onPick, onClose }: SegmentPickerProps) {
  const [multiplier, setMultiplier] = useState<Multiplier>(
    current && (current.ring === 'D' || current.ring === 'T') ? current.ring : 'S',
  );
  return (
    <Modal title={title} onClose={onClose} wide>
      {current && (
        <p className={styles.current}>
          Bisher: <strong>{dartName(current)}</strong>
        </p>
      )}
      <div className={ui.segmented} role="group" aria-label="Ring">
        {(['S', 'D', 'T'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={multiplier === m}
            onClick={() => setMultiplier(m)}
          >
            {MULTIPLIER_LABEL[m]}
          </button>
        ))}
      </div>
      <div className={styles.grid}>
        {SECTORS.map((n) => (
          <button
            key={n}
            type="button"
            className={styles.cell}
            onClick={() => onPick(MAKE[multiplier](n))}
            aria-label={`${MULTIPLIER_LABEL[multiplier]} ${n}`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className={styles.specials}>
        <button type="button" className={ui.button} onClick={() => onPick(SINGLE_BULL)}>
          25
        </button>
        <button type="button" className={ui.button} onClick={() => onPick(BULL)}>
          Bull
        </button>
        <button type="button" className={ui.button} onClick={() => onPick(MISS)}>
          Daneben
        </button>
      </div>
      <div className={ui.actions}>
        {onRemove && (
          <button type="button" className={`${ui.button} ${ui.danger}`} onClick={onRemove}>
            Dart entfernen
          </button>
        )}
        <button type="button" className={ui.button} onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </Modal>
  );
}
