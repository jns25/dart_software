import { audio } from '../audio/manager';
import { useSettings } from '../lib/settings';
import { useUpdate } from '../lib/update';
import { ConnectionStatus } from './ConnectionStatus';
import styles from './HeaderTools.module.css';

/** Right side of every header: sound on/off, settings, connection light. */
export function HeaderTools() {
  const muted = useSettings((s) => s.soundMuted);
  const update = useSettings((s) => s.update);
  const updateWaiting = useUpdate((s) => s.view?.available ?? false);
  return (
    <div className={styles.tools}>
      <button
        type="button"
        className={styles.icon}
        aria-pressed={muted}
        aria-label={muted ? 'Ton einschalten' : 'Ton ausschalten'}
        title={muted ? 'Ton ist aus' : 'Ton ist an'}
        data-testid="mute"
        onClick={() => {
          audio.unlock();
          update({ soundMuted: !muted });
        }}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
          {muted ? (
            <path
              d="M16 9l5 6m0-6l-5 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M16 8.5a5 5 0 010 7m2.5-9.5a9 9 0 010 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          )}
        </svg>
      </button>
      <a className={styles.link} href="#/statistik" data-testid="stats-link">
        Statistik
      </a>
      <a className={styles.link} href="#/einstellungen" data-testid="settings-link">
        Einstellungen
        {updateWaiting && (
          <span
            className={styles.dot}
            role="img"
            aria-label="Update verfügbar"
            title="Update verfügbar"
          />
        )}
      </a>
      <ConnectionStatus />
    </div>
  );
}
