import type { Player } from '@willy-pally/protocol';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import ui from '../components/ui.module.css';
import { useApp } from '../lib/socket';
import styles from './SettingsScreen.module.css';

async function send(url: string, method: string, body?: unknown): Promise<void> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? 'Das hat nicht geklappt');
  }
}

function PlayerRow({ player, onChanged }: { player: Player; onChanged: () => void }) {
  const pushToast = useApp((s) => s.pushToast);
  const [name, setName] = useState(player.name);
  const [callName, setCallName] = useState(player.callName);
  const [color, setColor] = useState(player.color);
  const [busy, setBusy] = useState(false);
  const archived = player.archivedAt !== null;
  const changed =
    name.trim() !== player.name || callName.trim() !== player.callName || color !== player.color;

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      pushToast('info', done);
      onChanged();
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Das hat nicht geklappt');
    } finally {
      setBusy(false);
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault();
    return run(
      () =>
        // Only what was edited: an untouched pronunciation follows the new name on the server.
        send(`/api/players/${player.id}`, 'PATCH', {
          ...(name.trim() !== player.name ? { name: name.trim() } : {}),
          ...(callName.trim() !== player.callName ? { callName: callName.trim() } : {}),
          ...(color !== player.color ? { color } : {}),
        }),
      `„${name.trim()}“ gespeichert`,
    );
  };

  return (
    <li data-testid="player-admin-row" data-archived={archived}>
      <form className={styles.playerRow} onSubmit={save} aria-label={`Spieler ${player.name}`}>
        <input
          type="color"
          className={styles.picker}
          value={color}
          onChange={(event) => setColor(event.target.value)}
          aria-label={`Farbe von ${player.name}`}
          disabled={busy}
        />
        <label className={styles.field}>
          <span className={styles.hint}>Name</span>
          <input
            className={ui.input}
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
            data-testid="player-name"
          />
        </label>
        <label className={styles.field}>
          <span className={styles.hint}>Aussprache</span>
          <input
            className={ui.input}
            value={callName}
            maxLength={40}
            onChange={(event) => setCallName(event.target.value)}
            disabled={busy}
            data-testid="player-callname"
          />
        </label>
        <button
          type="submit"
          className={ui.button}
          disabled={busy || !changed || name.trim() === '' || callName.trim() === ''}
          data-testid="player-save"
        >
          Speichern
        </button>
        {archived ? (
          <button
            type="button"
            className={ui.button}
            disabled={busy}
            onClick={() =>
              run(
                () => send(`/api/players/${player.id}/unarchive`, 'POST'),
                `„${player.name}“ ist wieder da`,
              )
            }
            data-testid="player-restore"
          >
            Wiederherstellen
          </button>
        ) : (
          <button
            type="button"
            className={`${ui.button} ${ui.danger}`}
            disabled={busy}
            onClick={() =>
              run(
                () => send(`/api/players/${player.id}/archive`, 'POST'),
                `„${player.name}“ entfernt`,
              )
            }
            data-testid="player-remove"
          >
            Entfernen
          </button>
        )}
      </form>
    </li>
  );
}

/** Rename, re-colour and remove players. Removing hides them; their games and statistics stay. */
export function PlayersSection() {
  const [players, setPlayers] = useState<Player[] | null>(null);

  const load = useCallback(() => {
    fetch('/api/players')
      .then((response) => response.json() as Promise<Player[]>)
      .then(setPlayers)
      .catch(() => setPlayers(null));
  }, []);
  useEffect(load, [load]);

  return (
    <section
      className={styles.section}
      aria-labelledby="players-admin-title"
      data-testid="players-admin"
    >
      <h2 id="players-admin-title" className={styles.heading}>
        Spieler
      </h2>
      {players === null ? (
        <p className={styles.hint}>Der Server ist nicht erreichbar.</p>
      ) : players.length === 0 ? (
        <p className={styles.hint}>Noch keine Spieler. Lege sie auf der Startseite an.</p>
      ) : (
        <ul className={styles.players}>
          {[...players]
            .sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null))
            .map((player) => (
              <PlayerRow
                key={`${player.id}:${player.name}:${player.callName}:${player.color}:${player.archivedAt ?? ''}`}
                player={player}
                onChanged={load}
              />
            ))}
        </ul>
      )}
      <span className={styles.hint}>
        „Aussprache“ ist, wie der Sprecher den Namen sagt. „Entfernen“ blendet einen Spieler nur
        aus: seine Spiele und seine Statistik bleiben erhalten, unter „Wiederherstellen“ kommt er
        zurück.
      </span>
    </section>
  );
}
