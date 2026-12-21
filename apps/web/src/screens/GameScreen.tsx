import type { DartRecord, Segment, TurnRecord } from '@willy-pally/engine';
import type { Snapshot } from '@willy-pally/protocol';
import { useEffect, useMemo, useState } from 'react';
import { ActivePlayer } from '../components/ActivePlayer';
import { Board } from '../components/Board';
import type { BoardDart } from '../components/Board';
import { CheckoutBar } from '../components/CheckoutBar';
import { HeaderTools } from '../components/HeaderTools';
import { Moment } from '../components/Moment';
import { ConfirmDialog, LegEndDialog, MatchEndDialog } from '../components/Dialogs';
import { PlayerList } from '../components/PlayerList';
import { SegmentPicker } from '../components/SegmentPicker';
import { SimulatorPanel } from '../components/SimulatorPanel';
import ui from '../components/ui.module.css';
import { fire } from '../lib/socket';
import styles from './GameScreen.module.css';

type MatchView = NonNullable<Snapshot['match']>;

interface GameScreenProps {
  snapshot: Snapshot;
  match: MatchView;
  /** Leave the game screen (back to the start screen). */
  onLeave: () => void;
}

type PickerTarget = { kind: 'add' } | { kind: 'edit'; dart: DartRecord; slot: number };

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
}

export function GameScreen({ snapshot, match, onLeave }: GameScreenProps) {
  const { state } = match;
  const turn = state.turns[state.turns.length - 1] as TurnRecord;
  const playing = state.phase === 'throwing' || state.phase === 'awaiting-takeout';
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const connection = snapshot.connection;

  const boardDarts = useMemo<BoardDart[]>(
    () => [
      ...turn.darts.map((d) => ({ id: d.id, segment: d.segment, coords: d.coords })),
      ...turn.extraDarts.map((d) => ({
        id: d.id,
        segment: d.segment,
        coords: d.coords,
        extra: true,
      })),
    ],
    [turn],
  );

  // The finish still possible with the darts left: its fields glow on the board.
  const guide = useMemo(
    () => (playing ? (match.checkout?.checkout ?? undefined) : undefined),
    [playing, match.checkout],
  );

  function openSlot(index: number) {
    const dart = turn.darts[index];
    setPicker(dart ? { kind: 'edit', dart, slot: index } : { kind: 'add' });
  }

  function pickSegment(segment: Segment) {
    if (!picker) return;
    if (picker.kind === 'add') fire({ type: 'addDart', segment, afterSeq: null });
    else fire({ type: 'correctDart', dartId: picker.dart.id, segment });
    setPicker(null);
  }

  function boardPick(segment: Segment, point: { x: number; y: number }) {
    if (!playing) return;
    // With a healthy simulator the click is a throw; otherwise it is a manual entry.
    if (snapshot.simulator && connection.level === 'green') {
      fire({ type: 'simThrowAt', x: point.x, y: point.y });
    } else fire({ type: 'addDart', segment, afterSeq: null });
  }

  const dialogOpen =
    picker !== null || confirmEnd || state.phase === 'finished' || (state.legOver && playing);

  // Shortcuts: Z undo, N next player, 1/2/3 edit that dart.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (dialogOpen || document.querySelector('[role="dialog"]')) return;
      if (event.key === 'z' || event.key === 'Z') {
        if (match.undoTarget !== null) fire({ type: 'undo' });
      } else if (event.key === 'n' || event.key === 'N') {
        if (playing) fire({ type: 'nextPlayer' });
      } else if (event.key === '1' || event.key === '2' || event.key === '3') {
        if (playing) openSlot(Number(event.key) - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function rematch() {
    fire({
      type: 'createMatch',
      playerIds: state.players.map((p) => p.id),
      config: { ...state.config, seed: Math.floor(Math.random() * 2 ** 31) },
    });
  }

  return (
    <div
      className={styles.screen}
      style={{
        ['--player' as string]:
          snapshot.players.find((p) => p.id === turn.playerId)?.color ?? 'var(--accent)',
      }}
    >
      <header className={styles.header}>
        <span className={styles.wordmark}>Willy Pally</span>
        <CheckoutBar display={playing ? match.checkout : null} />
        <HeaderTools />
      </header>

      {connection.level !== 'green' && playing && (
        <p className={styles.banner} role="alert" data-testid="connection-banner">
          Die Wurferkennung ist nicht verbunden. Darts kannst du über die Scheibe oder die
          Dart-Felder von Hand eintragen.
        </p>
      )}

      <div className={styles.body}>
        <aside className={styles.sidebar}>
          <PlayerList state={state} players={snapshot.players} />
          {snapshot.simulator && (
            <SimulatorPanel
              playing={playing}
              awaitingTakeout={state.phase === 'awaiting-takeout'}
            />
          )}
        </aside>

        <main className={styles.stage}>
          <div
            className={styles.info}
            style={{
              ['--player' as string]:
                snapshot.players.find((p) => p.id === turn.playerId)?.color ?? 'var(--accent)',
            }}
          >
            <ActivePlayer
              state={state}
              turn={turn}
              checkout={playing ? match.checkout : null}
              onSlot={openSlot}
            />
            <div className={styles.actions}>
              <button
                type="button"
                className={ui.button}
                disabled={match.undoTarget === null}
                onClick={() => fire({ type: 'undo' })}
                title="Taste Z"
              >
                Rückgängig
              </button>
              <button
                type="button"
                className={`${ui.button} ${ui.large}`}
                disabled={!playing}
                onClick={() => fire({ type: 'nextPlayer' })}
                title="Taste N"
                data-testid="next-player"
              >
                Nächster Spieler
              </button>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={!playing}
                onClick={() => setConfirmEnd(true)}
              >
                Spiel beenden
              </button>
            </div>
          </div>
          <div className={styles.boardWrap}>
            <Board darts={boardDarts} onPick={playing ? boardPick : undefined} guide={guide} />
          </div>
          <Moment turn={turn} />
        </main>
      </div>

      {picker && (
        <SegmentPicker
          title={picker.kind === 'add' ? 'Dart eintragen' : `Dart ${picker.slot + 1} korrigieren`}
          current={picker.kind === 'edit' ? picker.dart.segment : undefined}
          onRemove={
            picker.kind === 'edit'
              ? () => {
                  fire({ type: 'removeDart', dartId: picker.dart.id });
                  setPicker(null);
                }
              : undefined
          }
          onPick={pickSegment}
          onClose={() => setPicker(null)}
        />
      )}

      {confirmEnd && (
        <ConfirmDialog
          title="Spiel beenden?"
          text="Das laufende Spiel wird abgebrochen. Die Würfe bleiben im Protokoll gespeichert."
          confirmLabel="Spiel beenden"
          onCancel={() => setConfirmEnd(false)}
          onConfirm={() => {
            setConfirmEnd(false);
            fire({ type: 'abortMatch' });
            onLeave();
          }}
        />
      )}

      {state.legOver && playing && !picker && !confirmEnd && (
        <LegEndDialog
          state={state}
          onNext={() => fire({ type: 'nextPlayer' })}
          onUndo={() => fire({ type: 'undo' })}
        />
      )}

      {state.phase === 'finished' && (
        <MatchEndDialog
          state={state}
          color={
            snapshot.players.find(
              (p) =>
                p.id ===
                (state.matchResult?.winnerId ?? state.matchWinnerId ?? state.activePlayerId),
            )?.color ?? '#2f7df6'
          }
          onRematch={rematch}
          onNewGame={onLeave}
          onUndo={() => fire({ type: 'undo' })}
        />
      )}
    </div>
  );
}
