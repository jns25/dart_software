import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import ui from '../components/ui.module.css';
import { useApp } from '../lib/socket';
import styles from './SettingsScreen.module.css';

interface BackupInfo {
  name: string;
  kind: 'daily' | 'migration' | 'manual' | 'import' | 'other';
  size: number;
  createdAt: string;
}

interface ImportReport {
  playersAdded: number;
  playersSkipped: number;
  matchesAdded: number;
  matchesSkipped: number;
  templatesAdded: number;
  templatesSkipped: number;
  settingsAdded: number;
  settingsSkipped: number;
}

const KIND_LABEL: Record<BackupInfo['kind'], string> = {
  daily: 'Täglich',
  migration: 'Vor Update',
  manual: 'Von Hand',
  import: 'Vor Import',
  other: 'Sonstige',
};

function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function dateLabel(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Backups, export and import of everything (PLAN.md §6). */
export function DataSection() {
  const pushToast = useApp((s) => s.pushToast);
  const readOnly = useApp((s) => (s.snapshot?.storageNotice ?? null) !== null);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    fetch('/api/backups')
      .then((response) => (response.ok ? (response.json() as Promise<BackupInfo[]>) : []))
      .then(setBackups)
      .catch(() => setBackups([]));
  }, []);
  useEffect(load, [load]);

  async function createBackup() {
    setBusy(true);
    try {
      const response = await fetch('/api/backups', { method: 'POST' });
      if (!response.ok) throw new Error('Die Sicherung konnte nicht angelegt werden');
      setBackups((await response.json()) as BackupInfo[]);
      pushToast('info', 'Sicherung angelegt');
    } catch (error) {
      pushToast('error', error instanceof Error ? error.message : 'Fehler bei der Sicherung');
    } finally {
      setBusy(false);
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setReport(null);
    try {
      const body: unknown = JSON.parse(await file.text());
      const response = await fetch('/api/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as ImportReport & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Der Import ist fehlgeschlagen');
      setReport(result);
      load();
    } catch (error) {
      pushToast(
        'error',
        error instanceof SyntaxError
          ? 'Die Datei ist keine gültige JSON-Datei'
          : error instanceof Error
            ? error.message
            : 'Der Import ist fehlgeschlagen',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.section} aria-labelledby="data-title">
      <h2 id="data-title" className={styles.heading}>
        Daten
      </h2>
      <p className={styles.hint}>
        Alles liegt in einer Datenbank außerhalb des Programmordners und übersteht Updates. Vor
        jedem Update und einmal am Tag wird automatisch gesichert; die letzten 30 bleiben erhalten.
      </p>

      <div className={styles.field}>
        <span className={styles.label}>Export und Import</span>
        <div className={ui.row}>
          <a className={ui.button} href="/api/export" download data-testid="export">
            Alles exportieren
          </a>
          <button
            type="button"
            className={ui.button}
            disabled={busy || readOnly}
            onClick={() => fileInput.current?.click()}
          >
            Export-Datei einlesen
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={importFile}
            data-testid="import-file"
            aria-label="Export-Datei auswählen"
          />
        </div>
        <span className={styles.hint}>
          Der Import fügt nur hinzu, was fehlt. Vorhandene Spieler, Spiele und Einstellungen bleiben
          unverändert.
        </span>
        {report && (
          <p className={styles.result} role="status" data-testid="import-report">
            Importiert: {report.playersAdded} Spieler, {report.matchesAdded} Spiele,{' '}
            {report.templatesAdded} Vorlagen, {report.settingsAdded} Einstellungen. Übersprungen,
            weil schon vorhanden:{' '}
            {report.playersSkipped +
              report.matchesSkipped +
              report.templatesSkipped +
              report.settingsSkipped}
            .
          </p>
        )}
      </div>

      <div className={styles.field}>
        <span className={styles.label}>Sicherungen ({backups.length})</span>
        <div className={ui.row}>
          <button type="button" className={ui.button} disabled={busy} onClick={createBackup}>
            Jetzt sichern
          </button>
        </div>
        {backups.length === 0 ? (
          <span className={styles.hint}>Noch keine Sicherung vorhanden.</span>
        ) : (
          <ul className={styles.backups} data-testid="backups">
            {backups.slice(0, 8).map((backup) => (
              <li key={backup.name}>
                <a href={`/api/backups/${encodeURIComponent(backup.name)}`} download>
                  {KIND_LABEL[backup.kind]} · {dateLabel(backup.createdAt)}
                </a>
                <span>{sizeLabel(backup.size)}</span>
              </li>
            ))}
          </ul>
        )}
        {backups.length > 8 && (
          <span className={styles.hint}>
            Die {backups.length - 8} älteren liegen im Ordner „backups“ im Datenordner.
          </span>
        )}
        <span className={styles.hint}>
          Zurückspielen: Server beenden und die Sicherung statt der Datenbankdatei in den
          Datenordner legen.
        </span>
      </div>
    </section>
  );
}
