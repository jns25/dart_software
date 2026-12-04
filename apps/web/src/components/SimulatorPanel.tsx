import { parseSegment } from '@willy-pally/engine';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { fire, useApp } from '../lib/socket';
import { useSettings } from '../lib/settings';
import styles from './SimulatorPanel.module.css';
import ui from './ui.module.css';

interface SimulatorPanelProps {
  /** A match is running, so throwing makes sense. */
  playing: boolean;
  /** The turn is over and waits for the takeout. */
  awaitingTakeout: boolean;
}

const AUTO_INTERVAL_MS = 900;
/** How long the darts stay in the board before the simulator "pulls" them. */
const AUTO_TAKEOUT_MS = 2500;

/** Stand-in for the cameras during development: type a dart, throw at random, empty the board. */
export function SimulatorPanel({ playing, awaitingTakeout }: SimulatorPanelProps) {
  const open = useSettings((s) => s.simulatorOpen);
  const update = useSettings((s) => s.update);
  const connected = useApp(
    (s) => s.snapshot?.connection.components.some((c) => c.connected) ?? true,
  );
  const [text, setText] = useState('');
  const [sigma, setSigma] = useState(22);
  const [auto, setAuto] = useState(false);
  const [autoTakeout, setAutoTakeout] = useState(true);
  const [invalid, setInvalid] = useState(false);

  // Auto-play: throws at the suggested target, empties the board after each turn.
  useEffect(() => {
    if (!auto || !playing) return;
    const timer = setInterval(() => {
      fire(awaitingTakeout ? { type: 'simTakeout' } : { type: 'simRandom', sigma });
    }, AUTO_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [auto, playing, awaitingTakeout, sigma]);

  // Like Autodarts: once the turn is over, pulling the darts empties the board and ends the turn.
  useEffect(() => {
    if (!autoTakeout || !awaitingTakeout) return;
    const timer = setTimeout(() => fire({ type: 'simTakeout' }), AUTO_TAKEOUT_MS);
    return () => clearTimeout(timer);
  }, [autoTakeout, awaitingTakeout]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const segment = parseSegment(text);
    if (!segment) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setText('');
    fire({ type: 'simThrow', segment });
  }

  return (
    <section className={styles.panel} aria-label="Simulator">
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => update({ simulatorOpen: !open })}
      >
        Simulator {open ? '▾' : '▸'}
      </button>
      {open && (
        <div className={styles.body}>
          <form onSubmit={submit} className={styles.type}>
            <input
              className={ui.input}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setInvalid(false);
              }}
              aria-label="Dart tippen"
              aria-invalid={invalid}
              placeholder="z. B. T20, D16, 25, Bull"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className={ui.button} disabled={!playing}>
              Werfen
            </button>
          </form>
          {invalid && (
            <p className={styles.error}>
              Unbekannter Dart. Beispiele: S20, D16, T19, 25, Bull, Miss
            </p>
          )}
          <div className={styles.buttons}>
            <button
              type="button"
              className={ui.button}
              disabled={!playing}
              onClick={() => fire({ type: 'simRandom', sigma })}
            >
              Zufallswurf
            </button>
            <button
              type="button"
              className={ui.button}
              disabled={!playing}
              onClick={() => {
                for (let i = 0; i < 3; i++) fire({ type: 'simRandom', sigma });
                fire({ type: 'simTakeout' });
              }}
            >
              3 Darts + Ziehen
            </button>
            <button
              type="button"
              className={ui.button}
              disabled={!playing}
              onClick={() => fire({ type: 'simTakeout' })}
            >
              Board geleert
            </button>
          </div>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={autoTakeout}
              onChange={(e) => setAutoTakeout(e.target.checked)}
            />
            Darts nach 2,5 s automatisch ziehen
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Automatisch spielen
          </label>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={!connected}
              onChange={(e) => fire({ type: 'simConnection', connected: !e.target.checked })}
            />
            Verbindung getrennt simulieren
          </label>
          <label className={styles.slider}>
            Streuung {sigma} mm
            <input
              type="range"
              min={0}
              max={80}
              value={sigma}
              onChange={(e) => setSigma(Number(e.target.value))}
            />
          </label>
        </div>
      )}
    </section>
  );
}
