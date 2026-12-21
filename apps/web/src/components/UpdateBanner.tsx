import { useUpdate } from '../lib/update';
import styles from './UpdateBanner.module.css';

/** Opens the update group of the settings so the banner lands right on the button. */
export function openUpdateSettings(): void {
  try {
    localStorage.setItem('wp-group-update', '1');
  } catch {
    /* private mode: the group opens by itself when an update is waiting */
  }
}

/** Start screen notice: a newer version is on GitHub. Hidden while up to date. */
export function UpdateBanner() {
  const view = useUpdate((s) => s.view);
  if (!view?.available) return null;
  const busy = view.phase !== 'idle' && view.phase !== 'error';
  return (
    <div className={styles.banner} role="status" data-testid="update-banner">
      <svg className={styles.icon} viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
        <path
          d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className={styles.text}>
        <strong>Neue Version {view.latest} ist da</strong>
        <span>
          {busy
            ? 'Das Update läuft gerade …'
            : `Du nutzt ${view.current}. Aktualisieren dauert etwa eine Minute, deine Daten bleiben erhalten.`}
        </span>
      </div>
      <a
        className={styles.action}
        href="#/einstellungen"
        onClick={openUpdateSettings}
        data-testid="update-banner-link"
      >
        Zum Update
      </a>
    </div>
  );
}
