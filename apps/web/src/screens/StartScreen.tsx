import type { X01Config } from '@willy-pally/engine';
import type { Snapshot } from '@willy-pally/protocol';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { HeaderTools } from '../components/HeaderTools';
import { SimulatorPanel } from '../components/SimulatorPanel';
import ui from '../components/ui.module.css';
import { useSettings } from '../lib/settings';
import { useApp } from '../lib/socket';
import styles from './StartScreen.module.css';

interface StartScreenProps {
  snapshot: Snapshot | null;
  /** The match was created; switch to the game screen. */
  onStarted: () => void;
}

const START_SCORES = [301, 501, 701] as const;
const IN_LABEL = { straight: 'Straight In', double: 'Double In', master: 'Master In' } as const;
const OUT_LABEL = { single: 'Single Out', double: 'Double Out', master: 'Master Out' } as const;
const ORDER_LABEL = {
  fixed: 'Wie aufgestellt',
  random: 'Zufällig',
  'loser-starts': 'Verlierer beginnt',
  rotate: 'Reihum',
} as const;

async function addPlayer(name: string): Promise<void> {
  const response = await fetch('/api/players', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw new Error('Spieler konnte nicht angelegt werden');
}

interface Template {
  id: string;
  name: string;
  config: X01Config;
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Pick players, set their order and the game settings, then start. */
export function StartScreen({ snapshot, onStarted }: StartScreenProps) {
  const settings = useSettings();
  const pushToast = useApp((s) => s.pushToast);
  const [config, setConfig] = useState<X01Config>(settings.lastConfig);
  const [customScore, setCustomScore] = useState(
    !START_SCORES.some((s) => s === config.startScore),
  );
  const [lineup, setLineup] = useState<string[]>(settings.lastLineup);
  const [newName, setNewName] = useState('');
  const [starting, setStarting] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateName, setTemplateName] = useState('');

  const loadTemplates = useCallback(() => {
    fetch('/api/templates')
      .then((response) => (response.ok ? (response.json() as Promise<Template[]>) : []))
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);
  useEffect(loadTemplates, [loadTemplates]);

  async function saveTemplate(event: FormEvent) {
    event.preventDefault();
    const name = templateName.trim();
    if (!name) return;
    const response = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, config: { ...config, seed: 0 } }),
    }).catch(() => null);
    if (!response?.ok) {
      pushToast('error', 'Die Vorlage konnte nicht gespeichert werden');
      return;
    }
    setTemplateName('');
    pushToast('info', `Vorlage „${name}“ gespeichert`);
    loadTemplates();
  }

  async function removeTemplate(template: Template) {
    await fetch(`/api/templates/${template.id}`, { method: 'DELETE' }).catch(() => null);
    loadTemplates();
  }

  function applyTemplate(template: Template) {
    setConfig(template.config);
    setCustomScore(!START_SCORES.some((score) => score === template.config.startScore));
  }

  const players = useMemo(
    () => snapshot?.players.filter((p) => p.archivedAt === null) ?? [],
    [snapshot],
  );
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  // Players that were archived or removed since the last game drop out of the lineup.
  const order = lineup.filter((id) => byId.has(id));
  const pool = players.filter((p) => !order.includes(p.id));
  const connection = snapshot?.connection;
  const canStart = !!connection?.canStart && order.length > 0 && !starting;
  const blockedReason = !snapshot
    ? 'Keine Verbindung zum Server'
    : !connection?.canStart
      ? (connection?.reason ?? 'Keine Verbindung zur Wurferkennung')
      : order.length === 0
        ? 'Wähle mindestens einen Spieler'
        : null;

  const set = (patch: Partial<X01Config>) => setConfig((c) => ({ ...c, ...patch }));

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target] as string, next[index] as string];
    setLineup(next);
  }

  async function submitPlayer(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    try {
      await addPlayer(name);
      setNewName('');
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Fehler beim Anlegen');
    }
  }

  async function start() {
    setStarting(true);
    try {
      const seed = Math.floor(Math.random() * 2 ** 31);
      await useApp.getState().send({
        type: 'createMatch',
        playerIds: order,
        config: { ...config, seed },
      });
      settings.update({ lastConfig: config, lastLineup: order });
      onStarted();
    } catch {
      /* the refusal is already shown as a toast */
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.wordmark}>Willy Pally</h1>
        <HeaderTools />
      </header>

      <main className={styles.content}>
        <section className={styles.column} aria-labelledby="players-title">
          <h2 id="players-title" className={styles.heading}>
            Spieler
          </h2>

          <h3 className={styles.sub}>Reihenfolge ({order.length})</h3>
          {order.length === 0 ? (
            <p className={styles.empty}>Tippe unten auf einen Spieler, um ihn aufzustellen.</p>
          ) : (
            <ol className={styles.lineup} data-testid="lineup">
              {order.map((id, index) => {
                const player = byId.get(id)!;
                return (
                  <li
                    key={id}
                    className={styles.line}
                    style={{ ['--player' as string]: player.color }}
                  >
                    <span className={styles.pos}>{index + 1}</span>
                    <span className={styles.lineName}>{player.name}</span>
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      onClick={() => move(index, -1)}
                      disabled={index === 0}
                      aria-label={`${player.name} nach oben`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      onClick={() => move(index, 1)}
                      disabled={index === order.length - 1}
                      aria-label={`${player.name} nach unten`}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      onClick={() => setLineup(order.filter((x) => x !== id))}
                      aria-label={`${player.name} entfernen`}
                    >
                      Entfernen
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {order.length > 1 && (
            <button
              type="button"
              className={`${ui.button} ${styles.shuffle}`}
              onClick={() => setLineup(shuffled(order))}
            >
              Reihenfolge mischen
            </button>
          )}

          <h3 className={styles.sub}>Verfügbar</h3>
          <ul className={styles.pool} data-testid="pool">
            {pool.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className={styles.chip}
                  style={{ ['--player' as string]: player.color }}
                  onClick={() => setLineup([...order, player.id])}
                >
                  {player.name}
                </button>
              </li>
            ))}
            {pool.length > 1 && (
              <li>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  onClick={() => setLineup([...order, ...pool.map((p) => p.id)])}
                >
                  Alle aufstellen
                </button>
              </li>
            )}
          </ul>
          <form className={styles.add} onSubmit={submitPlayer}>
            <input
              className={ui.input}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Neuer Spieler"
              aria-label="Name des neuen Spielers"
              maxLength={40}
            />
            <button type="submit" className={ui.button} disabled={!newName.trim() || !snapshot}>
              Anlegen
            </button>
          </form>
          <a href="#/einstellungen" className={styles.empty} data-testid="manage-players">
            Spieler verwalten (umbenennen, entfernen)
          </a>
        </section>

        <section className={styles.column} aria-labelledby="rules-title">
          <h2 id="rules-title" className={styles.heading}>
            Spielart
          </h2>

          <div className={styles.field}>
            <span className={styles.label}>Vorlagen</span>
            {templates.length > 0 && (
              <ul className={styles.templates} data-testid="templates">
                {templates.map((template) => (
                  <li key={template.id}>
                    <button
                      type="button"
                      className={styles.chip}
                      onClick={() => applyTemplate(template)}
                    >
                      {template.name}
                    </button>
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      onClick={() => removeTemplate(template)}
                      aria-label={`Vorlage ${template.name} löschen`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={styles.field}>
            <span className={styles.label}>Startpunktzahl</span>
            <div className={ui.segmented} role="group" aria-label="Startpunktzahl">
              {START_SCORES.map((score) => (
                <button
                  key={score}
                  type="button"
                  aria-pressed={!customScore && config.startScore === score}
                  onClick={() => {
                    setCustomScore(false);
                    set({ startScore: score });
                  }}
                >
                  {score}
                </button>
              ))}
              <button type="button" aria-pressed={customScore} onClick={() => setCustomScore(true)}>
                Andere
              </button>
            </div>
            {customScore && (
              <input
                className={ui.input}
                type="number"
                min={2}
                max={9999}
                value={config.startScore}
                onChange={(event) =>
                  set({ startScore: Math.max(2, Number(event.target.value) || 2) })
                }
                aria-label="Eigene Startpunktzahl"
              />
            )}
          </div>

          <div className={styles.twin}>
            <label className={ui.field}>
              Einwurf
              <select
                className={ui.input}
                value={config.inRule}
                onChange={(event) => set({ inRule: event.target.value as X01Config['inRule'] })}
              >
                {Object.entries(IN_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.field}>
              Auswurf
              <select
                className={ui.input}
                value={config.outRule}
                onChange={(event) => set({ outRule: event.target.value as X01Config['outRule'] })}
              >
                {Object.entries(OUT_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={styles.twin}>
            <label className={ui.field}>
              Legs zum Sieg
              <input
                className={ui.input}
                type="number"
                min={1}
                value={config.legsToWin}
                onChange={(event) =>
                  set({ legsToWin: Math.max(1, Number(event.target.value) || 1) })
                }
              />
            </label>
            <label className={ui.field}>
              Sätze zum Sieg
              <select
                className={ui.input}
                value={config.setsToWin ?? 0}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  set({ setsToWin: value === 0 ? null : value });
                }}
              >
                <option value={0}>Keine Sätze</option>
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className={ui.field}>
            Startreihenfolge pro Leg
            <select
              className={ui.input}
              value={config.startOrder}
              onChange={(event) =>
                set({ startOrder: event.target.value as X01Config['startOrder'] })
              }
            >
              {Object.entries(ORDER_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.check}>
            <input
              type="checkbox"
              checked={config.continuePlaying}
              onChange={(event) => set({ continuePlaying: event.target.checked })}
            />
            Nach dem Sieger die weiteren Plätze ausspielen
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={config.roundLimit !== null}
              onChange={(event) => set({ roundLimit: event.target.checked ? 20 : null })}
            />
            Rundenlimit
            {config.roundLimit !== null && (
              <input
                className={`${ui.input} ${styles.small}`}
                type="number"
                min={1}
                value={config.roundLimit}
                onChange={(event) =>
                  set({ roundLimit: Math.max(1, Number(event.target.value) || 1) })
                }
                aria-label="Runden bis zum Limit"
              />
            )}
          </label>

          <form className={styles.add} onSubmit={saveTemplate}>
            <input
              className={ui.input}
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder="Diese Einstellungen als Vorlage"
              aria-label="Name der Vorlage"
              maxLength={60}
            />
            <button type="submit" className={ui.button} disabled={!templateName.trim()}>
              Vorlage speichern
            </button>
          </form>

          <div className={styles.startRow}>
            <button
              type="button"
              className={`${ui.button} ${ui.primary} ${ui.large}`}
              disabled={!canStart}
              onClick={start}
              data-testid="start"
            >
              Spiel starten
            </button>
            {blockedReason && (
              <p className={styles.reason} data-testid="start-reason">
                {blockedReason}
              </p>
            )}
          </div>
          {snapshot?.simulator && <SimulatorPanel playing={false} awaitingTakeout={false} />}
        </section>
      </main>
    </div>
  );
}
