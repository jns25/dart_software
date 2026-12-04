import { useApp } from '../lib/socket';
import styles from './Toasts.module.css';

/** Short messages for refused commands and the like; they disappear on their own. */
export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className={styles.stack} role="status" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          className={`${styles.toast} ${toast.kind === 'error' ? styles.error : ''}`}
          onClick={() => dismiss(toast.id)}
          title="Schließen"
        >
          {toast.text}
        </button>
      ))}
    </div>
  );
}
