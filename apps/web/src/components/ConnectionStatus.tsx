import { useEffect, useRef, useState } from 'react';
import { relativeTime } from '../lib/format';
import { useApp } from '../lib/socket';
import styles from './ConnectionStatus.module.css';
import ui from './ui.module.css';

const LEVEL_LABEL = {
  green: 'Bereit',
  yellow: 'Eingeschränkt',
  red: 'Keine Verbindung',
} as const;

/** Traffic-light pill in the header; opens a panel with the state of every component. */
export function ConnectionStatus() {
  const link = useApp((s) => s.link);
  const connection = useApp((s) => s.snapshot?.connection ?? null);
  const reconnect = useApp((s) => s.reconnect);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const serverDown = link !== 'open' || connection === null;
  const level = serverDown ? 'red' : connection.level;
  const label = serverDown
    ? link === 'connecting'
      ? 'Verbinde …'
      : 'Server nicht erreichbar'
    : LEVEL_LABEL[connection.level];

  return (
    <div className={styles.root} ref={root}>
      <button
        type="button"
        className={styles.pill}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
        data-testid="connection-pill"
        data-level={level}
      >
        <span className={`${styles.dot} ${styles[level]}`} aria-hidden="true" />
        {label}
      </button>

      {open && (
        <div className={styles.panel} role="region" aria-label="Verbindungsstatus">
          {serverDown ? (
            <p className={styles.note}>
              Die Oberfläche erreicht den Willy-Pally-Server nicht. Läuft er noch? Die Verbindung
              wird automatisch neu aufgebaut.
            </p>
          ) : (
            <ul className={styles.list}>
              {connection.components.map((component) => (
                <li key={component.id} className={styles.item}>
                  <span
                    className={`${styles.dot} ${component.connected ? styles.green : styles.red}`}
                    aria-hidden="true"
                  />
                  <span className={styles.name}>{component.label}</span>
                  <span className={styles.detail}>
                    {component.detail}
                    {component.connected && ` · ${relativeTime(component.lastMessageAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!serverDown && connection.reason && <p className={styles.note}>{connection.reason}</p>}
          <button type="button" className={`${ui.button} ${styles.reconnect}`} onClick={reconnect}>
            Neu verbinden
          </button>
        </div>
      )}
    </div>
  );
}
