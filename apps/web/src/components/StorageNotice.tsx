import { useApp } from '../lib/socket';
import styles from './StorageNotice.module.css';

/** Shown on every screen when the database is not writable (e.g. it comes from a newer version). */
export function StorageNotice() {
  const notice = useApp((s) => s.snapshot?.storageNotice ?? null);
  if (!notice) return null;
  return (
    <div className={styles.notice} role="alert" data-testid="storage-notice">
      {notice}
    </div>
  );
}
