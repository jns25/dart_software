import type { X01Config } from '@willy-pally/engine';
import type { Player, Snapshot } from '@willy-pally/protocol';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { HeaderTools } from '../components/HeaderTools';
import { PlayerEditor } from '../components/PlayerEditor';
import { UpdateBanner } from '../components/UpdateBanner';
import { SimulatorPanel } from '../components/SimulatorPanel';
import ui from '../components/ui.module.css';
import { send } from '../lib/api';
import { useDragOrder } from '../lib/dragOrder';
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
  try {
    await send('/api/players', 'POST', { name });
  } catch {
    throw new Error('Spieler konnte nicht angelegt werden');
  }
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

function Pencil() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Six dots: the handle for dragging a player to another place. */
function Grip() {
  return (
    <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true" fill="currentColor">
      {[3, 9, 15].map((y) => (
        <g key={y}>
          <circle cx="3" cy={y} r="1.5" />
          <circle cx="9" cy={y} r="1.5" />
        </g>
      ))}
    </svg>
  );
}

/** One row of the game setup: a label on the left, the control on the right. */
function Option({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.option}>
      <span className={styles.optionLabel}>{label}</span>
      <div className={styles.optionControl}>{children}</div>
    </div>
  );
}

function Segments<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className={ui.segmented} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          title={option.title}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Stepper({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label={`${label} verringern`}
      >
        −
      </button>
      <output aria-live="polite" data-testid="stepper-value">
        {value}
      </output>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={`${label} erhöhen`}>
        +
      </button>
    </div>
  );
}

function Avatar({ player }: { player: Player }) {
  return (
    <span className={styles.avatar} aria-hidden="true">
      {player.name.trim().charAt(0).toUpperCase()}
    </span>
  );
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
  const [editing, setEditing] = useState<string | null>(null);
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
  const removed = useMemo(
    () => snapshot?.players.filter((p) => p.archivedAt !== null) ?? [],
    [snapshot],
  );
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  // Players that were archived or removed since the last game drop out of the lineup.
  const order = lineup.filter((id) => byId.has(id));
  const pool = players.filter((p) => !order.includes(p.id));
  const editedPlayer = editing ? (byId.get(editing) ?? null) : null;
  const connection = snapshot?.connection;
  const sorter = useDragOrder(order, setLineup);
  const canStart = !!connection?.canStart && order.length > 0 && !starting;
  const blockedReason = !snapshot
    ? 'Keine Verbindung zum Server'
    : !connection?.canStart
      ? (connection?.reason ?? 'Keine Verbindung zur Wurferkennung')
      : order.length === 0
        ? 'Wähle mindestens einen Spieler'
        : null;

  const set = (patch: Partial<X01Config>) => setConfig((c) => ({ ...c, ...patch }));

  function toggleEdit(id: string) {
    setEditing((current) => (current === id ? null : id));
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

  async function restore(player: Player) {
    try {
      await send(`/api/players/${player.id}/unarchive`, 'POST');
      pushToast('info', `„${player.name}“ ist wieder da`);
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Das hat nicht geklappt');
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

  const legs = `${config.legsToWin} ${config.legsToWin === 1 ? 'Leg' : 'Legs'}`;
  const sets = config.setsToWin ? `, ${config.setsToWin} Sätze` : '';
  const summary = `${config.startScore} · ${OUT_LABEL[config.outRule]} · ${legs}${sets} · ${order.length} Spieler`;

  return (
    <div className={styles.screen}>
      <div className={styles.dial} aria-hidden="true" />
      <header className={styles.header}>
        <h1 className={styles.wordmark}>Willy Pally</h1>
        <HeaderTools />
      </header>

      <main className={styles.content}>
        <UpdateBanner />
        <div className={styles.grid}>
          <section className={styles.card} aria-labelledby="players-title">
            <h2 id="players-title" className={styles.heading}>
              Spieler
            </h2>

            <h3 className={styles.sub}>Reihenfolge ({order.length})</h3>
            {order.length === 0 ? (
              <p className={styles.empty}>Tippe unten auf einen Spieler, um ihn aufzustellen.</p>
            ) : (
              <ol className={styles.lineup} data-testid="lineup">
                {sorter.shown.map((id, index) => {
                  const player = byId.get(id)!;
                  const dragging = sorter.dragId === id;
                  return (
                    <li
                      key={id}
                      ref={sorter.setRow(id)}
                      className={`${styles.line} ${dragging ? styles.dragging : ''}`}
                      data-editing={editing === id}
                      data-dragging={dragging}
                      style={{
                        ['--player' as string]: player.color,
                        transform: dragging ? `translateY(${sorter.offset}px)` : undefined,
                      }}
                    >
                      <button
                        type="button"
                        className={styles.grip}
                        data-grip
                        aria-label={`${player.name} verschieben`}
                        title="Ziehen zum Sortieren (oder Pfeiltasten hoch und runter)"
                        {...sorter.gripProps(id)}
                      >
                        <Grip />
                      </button>
                      <span className={styles.pos}>{index + 1}</span>
                      <Avatar player={player} />
                      <span className={styles.lineName}>{player.name}</span>
                      <button
                        type="button"
                        className={styles.icon}
                        onClick={() => toggleEdit(id)}
                        aria-label={`${player.name} bearbeiten`}
                        aria-pressed={editing === id}
                        title="Bearbeiten"
                      >
                        <Pencil />
                      </button>
                      <button
                        type="button"
                        className={styles.icon}
                        onClick={() => setLineup(order.filter((x) => x !== id))}
                        aria-label={`${player.name} abwählen`}
                        title="Aus der Reihenfolge nehmen"
                      >
                        ×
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
                <li
                  key={player.id}
                  className={styles.chip}
                  data-editing={editing === player.id}
                  style={{ ['--player' as string]: player.color }}
                >
                  <button
                    type="button"
                    className={styles.chipMain}
                    onClick={() => setLineup([...order, player.id])}
                  >
                    <span className={styles.dot} aria-hidden="true" />
                    {player.name}
                  </button>
                  <button
                    type="button"
                    className={styles.chipEdit}
                    onClick={() => toggleEdit(player.id)}
                    aria-label={`${player.name} bearbeiten`}
                    aria-pressed={editing === player.id}
                    title="Bearbeiten"
                  >
                    <Pencil />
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
            {pool.length === 0 && order.length > 0 && (
              <p className={styles.empty}>Alle Spieler stehen in der Reihenfolge.</p>
            )}

            {editedPlayer && (
              <PlayerEditor
                key={editedPlayer.id}
                player={editedPlayer}
                onClose={() => setEditing(null)}
              />
            )}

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

            {removed.length > 0 && (
              <details className={styles.removed}>
                <summary>Entfernte Spieler ({removed.length})</summary>
                <ul>
                  {removed.map((player) => (
                    <li key={player.id}>
                      <span>{player.name}</span>
                      <button
                        type="button"
                        className={`${ui.button} ${ui.quiet}`}
                        onClick={() => restore(player)}
                        aria-label={`${player.name} wiederherstellen`}
                      >
                        Wiederherstellen
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section className={styles.card} aria-labelledby="rules-title">
            <h2 id="rules-title" className={styles.heading}>
              Spielart
            </h2>

            {templates.length > 0 && (
              <Option label="Vorlagen">
                <ul className={styles.templates} data-testid="templates">
                  {templates.map((template) => (
                    <li key={template.id} className={styles.template}>
                      <button type="button" onClick={() => applyTemplate(template)}>
                        {template.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTemplate(template)}
                        aria-label={`Vorlage ${template.name} löschen`}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </Option>
            )}

            <Option label="Startpunktzahl">
              <div className={styles.tiles} role="group" aria-label="Startpunktzahl">
                {START_SCORES.map((score) => (
                  <button
                    key={score}
                    type="button"
                    className={styles.tile}
                    aria-pressed={!customScore && config.startScore === score}
                    onClick={() => {
                      setCustomScore(false);
                      set({ startScore: score });
                    }}
                  >
                    {score}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${styles.tile} ${styles.tileText}`}
                  aria-pressed={customScore}
                  onClick={() => setCustomScore(true)}
                >
                  Andere
                </button>
              </div>
              {customScore && (
                <input
                  className={`${ui.input} ${styles.custom}`}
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
            </Option>

            <Option label="Einwurf">
              <Segments
                label="Einwurf"
                value={config.inRule}
                onChange={(inRule) => set({ inRule })}
                options={Object.entries(IN_LABEL).map(([value, label]) => ({
                  value: value as X01Config['inRule'],
                  label: label.replace(' In', ''),
                  title: label,
                }))}
              />
            </Option>

            <Option label="Auswurf">
              <Segments
                label="Auswurf"
                value={config.outRule}
                onChange={(outRule) => set({ outRule })}
                options={Object.entries(OUT_LABEL).map(([value, label]) => ({
                  value: value as X01Config['outRule'],
                  label: label.replace(' Out', ''),
                  title: label,
                }))}
              />
            </Option>

            <Option label="Legs zum Sieg">
              <Stepper
                label="Legs zum Sieg"
                value={config.legsToWin}
                min={1}
                onChange={(legsToWin) => set({ legsToWin })}
              />
            </Option>

            <Option label="Sätze zum Sieg">
              <Segments
                label="Sätze zum Sieg"
                value={config.setsToWin ?? 0}
                onChange={(value) => set({ setsToWin: value === 0 ? null : value })}
                options={[
                  { value: 0, label: 'Keine' },
                  ...[2, 3, 4, 5].map((n) => ({ value: n, label: String(n) })),
                ]}
              />
            </Option>

            <Option label="Wer beginnt">
              <Segments
                label="Startreihenfolge pro Leg"
                value={config.startOrder}
                onChange={(startOrder) => set({ startOrder })}
                options={Object.entries(ORDER_LABEL).map(([value, label]) => ({
                  value: value as X01Config['startOrder'],
                  label,
                }))}
              />
            </Option>

            <Option label="Weitere Plätze">
              <label className={styles.toggle}>
                <input
                  type="checkbox"
                  checked={config.continuePlaying}
                  onChange={(event) => set({ continuePlaying: event.target.checked })}
                />
                Nach dem Sieger die weiteren Plätze ausspielen
              </label>
            </Option>

            <Option label="Rundenlimit">
              <label className={styles.toggle}>
                <input
                  type="checkbox"
                  checked={config.roundLimit !== null}
                  onChange={(event) => set({ roundLimit: event.target.checked ? 20 : null })}
                />
                Rundenlimit
              </label>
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
            </Option>

            <form className={styles.templateForm} onSubmit={saveTemplate}>
              <input
                className={ui.input}
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
                placeholder="Diese Einstellungen als Vorlage merken"
                aria-label="Name der Vorlage"
                maxLength={60}
              />
              <button type="submit" className={ui.button} disabled={!templateName.trim()}>
                Vorlage speichern
              </button>
            </form>

            {snapshot?.simulator && <SimulatorPanel playing={false} awaitingTakeout={false} />}
          </section>
        </div>
      </main>

      <footer className={styles.bar}>
        <div className={styles.barInner}>
          <div className={styles.summary}>
            <span data-testid="start-summary">{summary}</span>
            {blockedReason && (
              <p className={styles.reason} data-testid="start-reason">
                {blockedReason}
              </p>
            )}
          </div>
          <button
            type="button"
            className={`${ui.button} ${ui.primary} ${ui.large}`}
            disabled={!canStart}
            onClick={start}
            data-testid="start"
          >
            Spiel starten
          </button>
        </div>
      </footer>
    </div>
  );
}
