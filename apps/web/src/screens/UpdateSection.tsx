import { useEffect, useRef, useState } from 'react';
import ui from '../components/ui.module.css';
import { useSettings } from '../lib/settings';
import { useUpdate } from '../lib/update';
import { useApp } from '../lib/socket';
import styles from './UpdateSection.module.css';

const PHASE_TEXT = {
  idle: '',
  downloading: 'Update wird geladen',
  unpacking: 'Update wird entpackt',
  restarting: 'Willy Pally startet neu',
  error: '',
} as const;

function when(iso: string | null): string {
  if (!iso) return 'noch nicht';
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

/** Version, manual check, the install button with its progress, and the on/off switch. */
export function UpdateSection() {
  const view = useUpdate((s) => s.view);
  const checking = useUpdate((s) => s.checking);
  const refresh = useUpdate((s) => s.refresh);
  const install = useUpdate((s) => s.install);
  const updateCheck = useSettings((s) => s.updateCheck);
  const setSettings = useSettings((s) => s.update);
  const matchRunning = useApp((s) => {
    const phase = s.snapshot?.match?.state.phase;
    return phase === 'throwing' || phase === 'awaiting-takeout';
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [wentDown, setWentDown] = useState(false);
  const waitedSince = useRef<number | null>(null);

  const phase = view?.phase ?? 'idle';
  const busy = phase === 'downloading' || phase === 'unpacking' || phase === 'restarting';

  // While an install runs: follow its progress, notice the restart and reload the page afterwards.
  useEffect(() => {
    if (!busy) {
      waitedSince.current = null;
      return;
    }
    waitedSince.current ??= Date.now();
    const id = setInterval(() => {
      void fetch('/api/update')
        .then(async (response) => {
          if (!response.ok) throw new Error('down');
          const next = (await response.json()) as typeof view;
          if (next && next.current !== view?.current) {
            window.location.reload();
            return;
          }
          if (next) useUpdate.setState({ view: next });
          // The server came back without the version changing: the old one started again.
          if (wentDown && next && next.phase === 'idle') window.location.reload();
        })
        .catch(() => setWentDown(true));
    }, 700);
    return () => clearInterval(id);
  }, [busy, view?.current, wentDown]);

  if (!view) {
    return <p className={styles.hint}>Der Stand der Updates ist gerade nicht abrufbar.</p>;
  }

  async function start() {
    setProblem(null);
    setWentDown(false);
    const error = await install();
    if (error) setProblem(error);
  }

  const slow = busy && waitedSince.current !== null && Date.now() - waitedSince.current > 90_000;

  return (
    <div className={styles.section} data-testid="update-section">
      <div className={styles.versions}>
        <div>
          <span className={styles.label}>Installiert</span>
          <strong className={styles.number} data-testid="update-current">
            {view.current}
          </strong>
        </div>
        <div>
          <span className={styles.label}>Neueste Version</span>
          <strong className={styles.number} data-testid="update-latest">
            {view.latest ?? '–'}
          </strong>
        </div>
        <div className={styles.checked}>
          Zuletzt geprüft: {when(view.checkedAt)}
          <button
            type="button"
            className={ui.button}
            disabled={checking || busy}
            onClick={() => void refresh(true)}
            data-testid="update-check"
          >
            {checking ? 'Prüfe …' : 'Jetzt prüfen'}
          </button>
        </div>
      </div>

      {view.checkError && (
        <p className={styles.warn} role="status" data-testid="update-check-error">
          {view.checkError}
        </p>
      )}
      {!view.available && !view.checkError && view.checkedAt && (
        <p className={styles.ok} data-testid="update-uptodate">
          {view.latest
            ? 'Du hast die neueste Version.'
            : 'Es ist noch keine Version veröffentlicht.'}
        </p>
      )}

      {view.available && (
        <div className={styles.card} data-testid="update-available">
          <h3 className={styles.title}>Version {view.latest} ist verfügbar</h3>
          {view.notes && <pre className={styles.notes}>{view.notes}</pre>}
          {busy ? (
            <div className={styles.progress} role="status" data-testid="update-progress">
              <div className={styles.bar}>
                <div
                  className={styles.fill}
                  style={{
                    width: `${Math.round((phase === 'downloading' ? view.progress : 1) * 100)}%`,
                  }}
                />
              </div>
              <span>
                {PHASE_TEXT[phase]}
                {phase === 'downloading' ? ` – ${Math.round(view.progress * 100)} %` : ' …'}
              </span>
              {phase === 'restarting' && (
                <span className={styles.hint}>
                  Die Seite lädt sich von selbst neu. Das schwarze Fenster nicht schließen.
                </span>
              )}
              {slow && (
                <span className={styles.warn}>
                  Der Neustart dauert ungewöhnlich lange. Schau ins schwarze Fenster: Dort steht,
                  was passiert ist. Die bisherige Version bleibt im Ordner „app.old“ erhalten.
                </span>
              )}
            </div>
          ) : (
            <div className={styles.actions}>
              <button
                type="button"
                className={`${ui.button} ${ui.primary}`}
                disabled={!view.canInstall || matchRunning}
                onClick={() => void start()}
                data-testid="update-install"
              >
                Jetzt aktualisieren
              </button>
              <span className={styles.hint}>
                {!view.canInstall
                  ? 'Selbst aktualisieren geht nur im Programmpaket (nicht in der Entwicklung).'
                  : matchRunning
                    ? 'Es läuft ein Spiel. Erst beenden, dann aktualisieren.'
                    : 'Lädt, prüft und startet danach neu. Deine Daten bleiben erhalten.'}
              </span>
            </div>
          )}
          {(problem || view.installError) && (
            <p className={styles.warn} role="alert" data-testid="update-error">
              {problem ?? view.installError}
            </p>
          )}
        </div>
      )}

      <label className={styles.toggle}>
        <input
          type="checkbox"
          checked={updateCheck}
          onChange={(event) => setSettings({ updateCheck: event.target.checked })}
        />
        <span>Beim Start nach Updates suchen</span>
      </label>
      <p className={styles.hint}>
        Dabei fragt das Programm bei GitHub nur nach der neuesten Version. Es werden keine Daten von
        dir gesendet. Updates werden erst nach deinem Klick geladen und eingespielt.
      </p>
    </div>
  );
}
