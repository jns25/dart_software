import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import ui from '../components/ui.module.css';
import { relativeTime } from '../lib/format';
import { useApp } from '../lib/socket';
import styles from './SourceSection.module.css';

type SourceKind = 'simulator' | 'autodarts';

interface SourceInfo {
  active: SourceKind;
  autodarts: {
    email: string;
    boardId: string;
    hasPassword: boolean;
    fromEnvironment: boolean;
    canSave: boolean;
  };
}

interface TestResult {
  ok: boolean;
  detail: string;
}

interface LiveLog {
  counts: { messages: number; throws: number; takeouts: number; ignored: number };
  recent: { at: string; kind: string; text: string }[];
}

/** Shows what Autodarts sends, so the first test at the board needs no database digging. */
function LiveMonitor() {
  const [log, setLog] = useState<LiveLog | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/source/log')
        .then((response) => (response.ok ? (response.json() as Promise<LiveLog | null>) : null))
        .then((data) => alive && setLog(data))
        .catch(() => alive && setLog(null));
    load();
    const timer = setInterval(load, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!log) return null;
  const { counts } = log;
  const stats = [
    { label: 'Nachrichten', value: counts.messages, warn: false },
    { label: 'Würfe', value: counts.throws, warn: false },
    { label: 'Takeouts', value: counts.takeouts, warn: false },
    { label: 'Nicht erkannt', value: counts.ignored, warn: counts.ignored > 0 },
  ];
  return (
    <div className={styles.block} data-testid="live-monitor">
      <div className={styles.head}>
        <h3 className={styles.heading}>Live-Mitschnitt</h3>
        <a
          className={`${ui.button} ${styles.download}`}
          href="/api/source/raw"
          download
          data-testid="live-download"
        >
          Mitschnitt herunterladen
        </a>
      </div>
      <ul className={styles.stats} aria-label="Zähler" data-testid="live-counts">
        {stats.map((stat) => (
          <li key={stat.label} data-warn={stat.warn}>
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </li>
        ))}
      </ul>
      {log.recent.length === 0 ? (
        <p className={styles.note}>
          Noch nichts angekommen. Wirf einen Dart oder starte ein Spiel bei Autodarts.
        </p>
      ) : (
        <ol className={styles.log} aria-label="Letzte Nachrichten">
          {[...log.recent].reverse().map((entry, index) => (
            <li key={`${entry.at}-${index}`} title={entry.text}>
              <time dateTime={entry.at}>
                {new Date(entry.at).toLocaleTimeString('de-DE')} {entry.kind}
              </time>
              <code>{entry.text.slice(0, 90)}</code>
            </li>
          ))}
        </ol>
      )}
      <p className={styles.note}>
        „Nicht erkannt“ sind Nachrichten, die Willy Pally nicht versteht. Der Mitschnitt (die
        letzten 300 Nachrichten) wird 14 Tage lang in der Datenbank gespeichert.
      </p>
    </div>
  );
}

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Das hat nicht geklappt');
  return data;
}

/** Which source the darts come from, and the Autodarts login with a connection test. */
export function SourceSection() {
  const pushToast = useApp((s) => s.pushToast);
  const component = useApp((s) => s.snapshot?.connection.components[0] ?? null);
  const [info, setInfo] = useState<SourceInfo | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [boardId, setBoardId] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'switch' | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);

  const apply = useCallback((next: SourceInfo) => {
    setInfo(next);
    setEmail(next.autodarts.email);
    setBoardId(next.autodarts.boardId);
    setPassword('');
  }, []);

  useEffect(() => {
    call<SourceInfo>('/api/source', 'GET')
      .then(apply)
      .catch(() => setInfo(null));
  }, [apply]);

  if (!info) {
    return (
      <section className={styles.section}>
        <p className={styles.hint}>Der Server ist nicht erreichbar.</p>
      </section>
    );
  }

  const locked = info.autodarts.fromEnvironment;
  const form = { email, password, boardId };
  const complete =
    email.trim() !== '' && boardId.trim() !== '' && (password !== '' || info.autodarts.hasPassword);

  async function run<T>(kind: 'save' | 'test' | 'switch', action: () => Promise<T>): Promise<void> {
    setBusy(kind);
    try {
      await action();
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Das hat nicht geklappt');
    } finally {
      setBusy(null);
    }
  }

  const choose = (active: SourceKind) =>
    // Only the choice changes: what was typed into the form stays.
    run('switch', async () => setInfo(await call<SourceInfo>('/api/source', 'PUT', { active })));

  const save = (event: FormEvent) => {
    event.preventDefault();
    return run('save', async () => {
      apply(await call<SourceInfo>('/api/source/autodarts', 'PUT', form));
      setResult(null);
      pushToast('info', 'Zugangsdaten gespeichert');
    });
  };

  const test = () =>
    run('test', async () => {
      setResult(null);
      setResult(await call<TestResult>('/api/source/autodarts/test', 'POST', form));
    });

  const forget = () =>
    run('save', async () => {
      apply(await call<SourceInfo>('/api/source/autodarts', 'DELETE'));
      setResult(null);
      pushToast('info', 'Zugangsdaten gelöscht');
    });

  return (
    <section className={styles.section} data-testid="source">
      <div className={styles.block}>
        <h3 className={styles.heading}>Woher kommen die Würfe?</h3>
        <div className={ui.segmented} role="group" aria-label="Wurfquelle">
          <button
            type="button"
            aria-pressed={info.active === 'autodarts'}
            disabled={busy !== null}
            onClick={() => choose('autodarts')}
            data-testid="source-autodarts"
          >
            Autodarts
          </button>
          <button
            type="button"
            aria-pressed={info.active === 'simulator'}
            disabled={busy !== null}
            onClick={() => choose('simulator')}
            data-testid="source-simulator"
          >
            Simulator
          </button>
        </div>
        {component && (
          <p
            className={styles.status}
            role="status"
            data-ok={component.connected}
            data-testid="source-status"
          >
            <span className={styles.dot} aria-hidden="true" />
            <span>
              {component.connected ? 'Verbunden' : 'Nicht verbunden'}: {component.detail}
              {component.connected &&
                ` · letzte Nachricht ${relativeTime(component.lastMessageAt)}`}
            </span>
          </p>
        )}
        {info.active === 'simulator' && (
          <p className={styles.note}>
            Der Simulator zeigt im Spiel ein Bedienfeld zum Probewerfen. Seine Würfe landen in
            derselben Datenbank und sind als „simulator“ gekennzeichnet.
          </p>
        )}
      </div>

      {info.active === 'autodarts' && <LiveMonitor />}

      <form className={styles.block} onSubmit={save} aria-label="Autodarts-Zugangsdaten">
        <h3 className={styles.heading}>Autodarts-Zugangsdaten</h3>
        <div className={styles.credentials}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>E-Mail</span>
            <input
              className={ui.input}
              type="email"
              autoComplete="off"
              value={email}
              disabled={locked}
              onChange={(event) => setEmail(event.target.value)}
              data-testid="autodarts-email"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Passwort</span>
            <input
              className={ui.input}
              type="password"
              autoComplete="new-password"
              value={password}
              placeholder={info.autodarts.hasPassword ? 'gespeichert' : ''}
              disabled={locked}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="autodarts-password"
            />
          </label>
          <label className={`${styles.field} ${styles.full}`}>
            <span className={styles.fieldLabel}>
              Board-ID (auf play.autodarts.io unter „Meine Boards“)
            </span>
            <input
              className={ui.input}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={boardId}
              disabled={locked}
              onChange={(event) => setBoardId(event.target.value)}
              data-testid="autodarts-board"
            />
          </label>
        </div>

        <div className={styles.actions}>
          <button
            type="submit"
            className={`${ui.button} ${ui.primary}`}
            disabled={locked || !complete || busy !== null || !info.autodarts.canSave}
            data-testid="autodarts-save"
          >
            Speichern
          </button>
          <button
            type="button"
            className={ui.button}
            disabled={!complete || busy !== null}
            onClick={test}
            data-testid="autodarts-test"
          >
            {busy === 'test' ? 'Teste …' : 'Verbindung testen'}
          </button>
          {info.autodarts.hasPassword && !locked && (
            <>
              <span className={styles.spacer} />
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy !== null}
                onClick={forget}
              >
                Zugangsdaten löschen
              </button>
            </>
          )}
        </div>

        {result && (
          <p
            className={styles.status}
            role="status"
            data-ok={result.ok}
            data-testid="autodarts-result"
          >
            <span className={styles.dot} aria-hidden="true" />
            <span>{result.detail}</span>
          </p>
        )}
        {locked && (
          <p className={styles.note}>
            Die Zugangsdaten kommen aus den Umgebungsvariablen WP_AUTODARTS_* und lassen sich hier
            nicht ändern.
          </p>
        )}
        <details className={styles.help}>
          <summary>Hinweise zu den Zugangsdaten</summary>
          <ul>
            <li>Konten mit Zwei-Faktor-Anmeldung funktionieren nicht.</li>
            <li>
              Das Passwort liegt nur als Datei im Datenordner (<code>autodarts.json</code>), nicht
              in der Datenbank, in Exporten oder in Sicherungen.
            </li>
            <li>Der Test speichert nichts und stört eine laufende Verbindung nicht.</li>
          </ul>
        </details>
      </form>
    </section>
  );
}
