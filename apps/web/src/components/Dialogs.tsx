import type { MatchState } from '@willy-pally/engine';
import { Confetti } from './Confetti';
import { Modal } from './Modal';
import { Victory } from './Victory';
import styles from './Dialogs.module.css';
import ui from './ui.module.css';

function nameOf(state: MatchState, id: string): string {
  return state.players.find((p) => p.id === id)?.name ?? id;
}

interface LegEndProps {
  state: MatchState;
  onNext: () => void;
  onUndo: () => void;
}

/** A leg was decided. The next one starts with the takeout or this button. */
export function LegEndDialog({ state, onNext, onUndo }: LegEndProps) {
  const result = state.legResults[state.legResults.length - 1];
  const winnerId = result?.winnerId ?? state.legWinnerId ?? state.activePlayerId;
  return (
    <Modal title={`${nameOf(state, winnerId)} gewinnt das Leg`}>
      <Confetti intensity="leg" />
      {result && state.config.continuePlaying && (
        <ol className={styles.ranking}>
          {result.ranking.map((entry) => (
            <li key={entry.playerId}>
              <span>{entry.rank}.</span>
              <span>{nameOf(state, entry.playerId)}</span>
              <span className={styles.muted}>
                {entry.finished ? 'ausgecheckt' : `Rest ${entry.remaining}`}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className={styles.hint}>Darts ziehen, dann geht es mit dem nächsten Leg weiter.</p>
      <div className={ui.actions}>
        <button type="button" className={ui.button} onClick={onUndo}>
          Rückgängig
        </button>
        <button
          type="button"
          className={`${ui.button} ${ui.primary}`}
          onClick={onNext}
          data-autofocus
          data-testid="next-leg"
        >
          Nächstes Leg
        </button>
      </div>
    </Modal>
  );
}

interface MatchEndProps {
  state: MatchState;
  /** Colour of the winner, for the celebration. */
  color: string;
  onRematch: () => void;
  onNewGame: () => void;
  onUndo: () => void;
}

/** Match won: the celebration screen with the final ranking and the choice to play again. */
export function MatchEndDialog(props: MatchEndProps) {
  return <Victory {...props} />;
}

interface ConfirmProps {
  title: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ title, text, confirmLabel, onConfirm, onCancel }: ConfirmProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className={styles.hint}>{text}</p>
      <div className={ui.actions}>
        <button type="button" className={ui.button} onClick={onCancel} data-autofocus>
          Abbrechen
        </button>
        <button type="button" className={`${ui.button} ${ui.danger}`} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
