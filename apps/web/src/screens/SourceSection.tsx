import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import ui from '../components/ui.module.css';
import { relativeTime } from '../lib/format';
import { useApp } from '../lib/socket';
import styles from './SettingsScreen.module.css';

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
  return (
    <div className={styles.field} data-testid="live-monitor">
      <span className={styles.label}>Live-Mitschnitt von Autodarts</span>
      <p className={styles.result} role="status" data-testid="live-counts">
        {counts.messages} Nachrichten: {counts.throws} mit Wurf, {counts.takeouts} Takeout,{' '}
        {counts.ignored} nicht erkannt
      </p>
      {log.recent.length === 0 ? (
        <span className={styles.hint}>
          Noch nichts angekommen. Wirf einen Dart oder starte ein Spiel bei Autodarts.
        </span>
      ) : (
        <ol className={`${styles.backups} ${styles.log}`} aria-label="Letzte Nachrichten">
          {[...log.recent].reverse().map((entry, index) => (
            <li key={`${entry.at}-${index}`} title={entry.text}>
              <span>
                {new Date(entry.at).toLocaleTimeString('de-DE')} · {entry.kind}
              </span>
              <code>{entry.text.slice(0, 90)}</code>
            </li>
          ))}
        </ol>
      )}
      <a className={ui.button} href="/api/source/raw" download data-testid="live-download">
        Mitschnitt herunterladen (letzte 300 Nachrichten)
      </a>
      <span className={styles.hint}>
        Nicht erkannt heißt: Willy Pally versteht die Nachricht nicht. Fahre mit der Maus über eine
        Zeile für den ganzen Text. Alles wird 14 Tage lang in der Datenbank mitgeschrieben.
      </span>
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
      <section className={styles.section} aria-labelledby="source-title">
        <h2 id="source-title" className={styles.heading}>
          Wurfquelle
        </h2>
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
    <section className={styles.section} aria-labelledby="source-title" data-testid="source">
      <h2 id="source-title" className={styles.heading}>
        Wurfquelle
      </h2>

      <div className={styles.field}>
        <span className={styles.label}>Woher kommen die Würfe?</span>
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
          <p className={styles.result} role="status" data-testid="source-status">
            {component.connected ? 'Verbunden' : 'Nicht verbunden'}: {component.detail}
            {component.connected && ` · letzte Nachricht ${relativeTime(component.lastMessageAt)}`}
          </p>
        )}
        <span className={styles.hint}>
          Der Simulator zeigt das Bedienfeld zum Probewerfen im Spiel. Spiele, die du damit machst,
          landen in derselben Datenbank, die Würfe sind aber als „simulator“ gekennzeichnet.
        </span>
      </div>

      {info.active === 'autodarts' && <LiveMonitor />}

      <form className={styles.field} onSubmit={save} aria-label="Autodarts-Zugangsdaten">
        <span className={styles.label}>Autodarts-Zugangsdaten</span>
        <label className={styles.field}>
          <span className={styles.hint}>E-Mail</span>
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
          <span className={styles.hint}>Passwort</span>
          <input
            className={ui.input}
            type="password"
            autoComplete="new-password"
            value={password}
            placeholder={info.autodarts.hasPassword ? 'gespeichert (leer lassen zum Behalten)' : ''}
            disabled={locked}
            onChange={(event) => setPassword(event.target.value)}
            data-testid="autodarts-password"
          />
        </label>
        <label className={styles.field}>
          <span className={styles.hint}>Board-ID</span>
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

        <div className={ui.row}>
          <button
            type="button"
            className={ui.button}
            disabled={!complete || busy !== null}
            onClick={test}
            data-testid="autodarts-test"
          >
            {busy === 'test' ? 'Teste …' : 'Verbindung testen'}
          </button>
          <button
            type="submit"
            className={ui.button}
            disabled={locked || !complete || busy !== null || !info.autodarts.canSave}
            data-testid="autodarts-save"
          >
            Speichern
          </button>
          {info.autodarts.hasPassword && !locked && (
            <button type="button" className={ui.button} disabled={busy !== null} onClick={forget}>
              Zugangsdaten löschen
            </button>
          )}
        </div>

        {result && (
          <p
            className={styles.result}
            role="status"
            data-ok={result.ok}
            data-testid="autodarts-result"
          >
            {result.ok ? '✓ ' : '✗ '}
            {result.detail}
          </p>
        )}
        {locked && (
          <span className={styles.hint}>
            Die Zugangsdaten kommen aus den Umgebungsvariablen WP_AUTODARTS_* und lassen sich hier
            nicht ändern.
          </span>
        )}
        <span className={styles.hint}>
          Die Board-ID findest du auf play.autodarts.io unter „Meine Boards“. Konten mit
          Zwei-Faktor-Anmeldung funktionieren nicht. Das Passwort liegt nur als Datei im Datenordner
          (<code>autodarts.json</code>), nicht in der Datenbank, und taucht weder in Exporten noch
          in Sicherungen auf. Der Test speichert nichts und stört eine laufende Verbindung nicht.
        </span>
      </form>
    </section>
  );
}
