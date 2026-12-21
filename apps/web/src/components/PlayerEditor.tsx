import type { Player } from '@willy-pally/protocol';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { send } from '../lib/api';
import { useApp } from '../lib/socket';
import ui from './ui.module.css';
import styles from './PlayerEditor.module.css';

export const PLAYER_PALETTE = [
  '#3b82f6',
  '#f59e0b',
  '#10b981',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#84cc16',
  '#06b6d4',
  '#a855f7',
  '#eab308',
] as const;

interface PlayerEditorProps {
  player: Player;
  onClose: () => void;
}

/** Rename, change the pronunciation or colour, or remove one player, right where they are picked. */
export function PlayerEditor({ player, onClose }: PlayerEditorProps) {
  const pushToast = useApp((s) => s.pushToast);
  const [name, setName] = useState(player.name);
  const [callName, setCallName] = useState(player.callName);
  const [color, setColor] = useState(player.color);
  const [busy, setBusy] = useState(false);
  const changed =
    name.trim() !== player.name || callName.trim() !== player.callName || color !== player.color;

  async function run(action: () => Promise<void>, done: string, close: boolean) {
    setBusy(true);
    try {
      await action();
      pushToast('info', done);
      if (close) onClose();
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Das hat nicht geklappt');
    } finally {
      setBusy(false);
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault();
    // Only what was edited: an untouched pronunciation follows the new name on the server.
    return run(
      () =>
        send(`/api/players/${player.id}`, 'PATCH', {
          ...(name.trim() !== player.name ? { name: name.trim() } : {}),
          ...(callName.trim() !== player.callName ? { callName: callName.trim() } : {}),
          ...(color !== player.color ? { color } : {}),
        }),
      `„${name.trim()}“ gespeichert`,
      true,
    );
  };

  return (
    <form
      className={styles.editor}
      onSubmit={save}
      aria-label={`${player.name} bearbeiten`}
      data-testid="player-editor"
      style={{ ['--player' as string]: color }}
    >
      <div className={styles.fields}>
        <label className={ui.field}>
          Name
          <input
            className={ui.input}
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            autoFocus
            data-testid="player-name"
          />
        </label>
        <label className={ui.field}>
          Aussprache
          <input
            className={ui.input}
            value={callName}
            maxLength={40}
            onChange={(event) => setCallName(event.target.value)}
            disabled={busy}
            data-testid="player-callname"
          />
        </label>
      </div>

      <div className={ui.field}>
        Farbe
        <div className={styles.palette} role="group" aria-label="Farbe">
          {PLAYER_PALETTE.map((value) => (
            <button
              key={value}
              type="button"
              className={styles.swatch}
              style={{ background: value }}
              aria-label={`Farbe ${value}`}
              aria-pressed={color.toLowerCase() === value}
              onClick={() => setColor(value)}
              disabled={busy}
            />
          ))}
          <input
            type="color"
            className={styles.custom}
            value={color}
            onChange={(event) => setColor(event.target.value)}
            aria-label="Eigene Farbe"
            disabled={busy}
          />
        </div>
      </div>

      <div className={styles.actions}>
        <button
          type="submit"
          className={`${ui.button} ${ui.primary}`}
          disabled={busy || !changed || name.trim() === '' || callName.trim() === ''}
          data-testid="player-save"
        >
          Speichern
        </button>
        <button type="button" className={ui.button} onClick={onClose} disabled={busy}>
          Abbrechen
        </button>
        <button
          type="button"
          className={`${ui.button} ${ui.danger} ${styles.remove}`}
          disabled={busy}
          onClick={() =>
            run(
              () => send(`/api/players/${player.id}/archive`, 'POST'),
              `„${player.name}“ entfernt`,
              true,
            )
          }
          data-testid="player-remove"
        >
          Spieler entfernen
        </button>
      </div>
      <p className={styles.hint}>
        „Aussprache“ ist, wie der Sprecher den Namen sagt. Entfernen blendet nur aus: Spiele und
        Statistik bleiben erhalten.
      </p>
    </form>
  );
}
