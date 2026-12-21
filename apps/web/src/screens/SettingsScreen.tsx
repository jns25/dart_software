import { useEffect, useState } from 'react';
import { SOUND_EVENTS, SOUND_LABELS } from '../audio/events';
import { audio, STANDARD_PACK_ID } from '../audio/manager';
import { Group } from '../components/Group';
import ui from '../components/ui.module.css';
import { useSettings } from '../lib/settings';
import { useUpdate } from '../lib/update';
import styles from './SettingsScreen.module.css';
import { DataSection } from './DataSection';
import { SourceSection } from './SourceSection';
import { SpeechSection } from './SpeechSection';
import { UpdateSection } from './UpdateSection';

interface SettingsScreenProps {
  /** Leave the settings (back to where the user came from). */
  onBack: () => void;
}

const MARK_COLORS = [
  { value: '#f6c744', name: 'Gelb' },
  { value: '#ff8a3d', name: 'Orange' },
  { value: '#22d3ee', name: 'Türkis' },
  { value: '#ff5fa2', name: 'Pink' },
  { value: '#a3e635', name: 'Limette' },
] as const;

export function SettingsScreen({ onBack }: SettingsScreenProps) {
  const settings = useSettings();
  const [packs, setPacks] = useState<string[]>([]);
  const update = useUpdate((s) => s.view);

  useEffect(() => {
    fetch('/api/sounds')
      .then((response) => (response.ok ? (response.json() as Promise<string[]>) : []))
      .then(setPacks)
      .catch(() => setPacks([]));
  }, []);

  // A pack that was removed from disk stays selectable until the user picks another one.
  const packNames =
    packs.includes(settings.soundPack) || settings.soundPack === STANDARD_PACK_ID
      ? packs
      : [...packs, settings.soundPack];

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={ui.button} onClick={onBack} data-testid="settings-back">
          Zurück
        </button>
        <h1 className={styles.title}>Einstellungen</h1>
      </header>

      <main className={styles.content}>
        <Group
          id="update"
          title="Updates"
          summary={
            update?.available
              ? `Version ${update.latest} ist verfügbar`
              : `Installiert: Version ${update?.current ?? '–'}`
          }
          defaultOpen={update?.available ?? false}
        >
          <UpdateSection />
        </Group>

        <Group
          id="source"
          title="Wurfquelle"
          summary="Autodarts oder Simulator, Zugangsdaten und Verbindungstest"
          defaultOpen
        >
          <SourceSection />
        </Group>

        <Group id="look" title="Darstellung" summary="Farbschema, Markierfarbe und Schriftgröße">
          <div className={styles.section}>
            <div className={styles.field}>
              <span className={styles.label}>Markierfarbe für Treffer</span>
              <div className={styles.swatches} role="group" aria-label="Markierfarbe">
                {MARK_COLORS.map((color) => (
                  <button
                    key={color.value}
                    type="button"
                    className={styles.swatch}
                    style={{ background: color.value }}
                    aria-label={color.name}
                    aria-pressed={settings.markColor.toLowerCase() === color.value}
                    onClick={() => settings.update({ markColor: color.value })}
                  />
                ))}
                <input
                  type="color"
                  className={styles.picker}
                  value={settings.markColor}
                  onChange={(event) => settings.update({ markColor: event.target.value })}
                  aria-label="Eigene Markierfarbe"
                />
              </div>
            </div>

            <div className={styles.field}>
              <span className={styles.label}>Farbschema</span>
              <div className={ui.segmented} role="group" aria-label="Farbschema">
                <button
                  type="button"
                  aria-pressed={settings.theme === 'dark'}
                  onClick={() => settings.update({ theme: 'dark' })}
                >
                  Dunkel
                </button>
                <button
                  type="button"
                  aria-pressed={settings.theme === 'light'}
                  onClick={() => settings.update({ theme: 'light' })}
                >
                  Hell
                </button>
              </div>
            </div>

            <label className={styles.field}>
              <span className={styles.label}>
                Schriftgröße für den Abstand zum Bildschirm: {Math.round(settings.scale * 100)} %
              </span>
              <input
                type="range"
                min={0.8}
                max={2}
                step={0.1}
                value={settings.scale}
                onChange={(event) => settings.update({ scale: Number(event.target.value) })}
              />
            </label>
          </div>
        </Group>

        <Group id="sound" title="Ton" summary="Lautstärke, Sound-Pack und Probehören">
          <div className={styles.section}>
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={settings.soundMuted}
                onChange={(event) => settings.update({ soundMuted: event.target.checked })}
              />
              Alles stumm
            </label>

            <label className={styles.field}>
              <span className={styles.label}>
                Lautstärke der Effekte: {Math.round(settings.effectsVolume * 100)} %
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.effectsVolume}
                onChange={(event) => settings.update({ effectsVolume: Number(event.target.value) })}
                aria-label="Lautstärke der Effekte"
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>Sound-Pack</span>
              <select
                className={ui.input}
                value={settings.soundPack}
                onChange={(event) => settings.update({ soundPack: event.target.value })}
              >
                <option value={STANDARD_PACK_ID}>Standard (eingebaut)</option>
                {packNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <span className={styles.hint}>
                Eigene Packs: Ordner mit einer <code>manifest.json</code> im Ordner{' '}
                <code>sounds</code> des Datenordners.
              </span>
            </label>

            <div className={styles.field}>
              <span className={styles.label}>Anhören</span>
              <div className={styles.preview}>
                {SOUND_EVENTS.map((event) => (
                  <button
                    key={event}
                    type="button"
                    className={ui.button}
                    onClick={() => {
                      audio.unlock();
                      audio.play(event);
                    }}
                  >
                    {SOUND_LABELS[event]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Group>

        <Group id="speech" title="Sprecher" summary="Stimme, Ansagen und Wortlaut">
          <SpeechSection />
        </Group>

        <Group id="data" title="Daten" summary="Sicherungen, Export und Import">
          <DataSection />
        </Group>
      </main>
    </div>
  );
}
