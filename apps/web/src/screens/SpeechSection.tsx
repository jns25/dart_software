import { useEffect, useState } from 'react';
import { fillTemplate } from '../audio/announce';
import { announcer, germanVoices, pickVoice } from '../audio/speech';
import { audio } from '../audio/manager';
import ui from '../components/ui.module.css';
import { useSettings } from '../lib/settings';
import { DEFAULT_TEMPLATES, SAY_LABELS, TEMPLATE_LABELS } from '../lib/speech-settings';
import type { SayKey, TemplateKey } from '../lib/speech-settings';
import styles from './SettingsScreen.module.css';

/** The announcer part of the settings: voice, volume, speed, which announcements, their wording. */
export function SpeechSection() {
  const settings = useSettings();
  const { speech } = settings;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(germanVoices);

  useEffect(() => {
    if (!announcer.available) return;
    const refresh = () => setVoices(germanVoices());
    refresh();
    speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, []);

  const change = (patch: Partial<typeof speech>) =>
    settings.update({ speech: { ...speech, ...patch } });

  function test() {
    audio.unlock();
    announcer.cancel();
    announcer.say(
      ['Hundertachtzig!', fillTemplate(speech.templates.rest, { name: 'Jonas', rest: 141 })],
      speech,
    );
  }

  const chosen = pickVoice(voices, speech.voice);

  return (
    <section className={styles.section} aria-labelledby="speech-title">
      <h2 id="speech-title" className={styles.heading}>
        Sprecher
      </h2>

      {!announcer.available && (
        <p className={styles.warning}>Dieser Browser kann nicht sprechen.</p>
      )}
      {announcer.available && voices.length === 0 && (
        <p className={styles.warning} data-testid="no-voice">
          Es ist keine deutsche Stimme installiert. In den Windows-Einstellungen unter „Sprache“
          lässt sich eine ergänzen; bis dahin spricht der Browser mit seiner Standardstimme.
        </p>
      )}

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={speech.enabled}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        Ansagen sprechen
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Stimme</span>
        <select
          className={ui.input}
          value={speech.voice}
          onChange={(event) => change({ voice: event.target.value })}
          disabled={voices.length === 0}
        >
          <option value="">Automatisch{chosen ? ` (${chosen.name})` : ''}</option>
          {voices.map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>
              {voice.name}
              {voice.localService ? '' : ' (braucht Internet)'}
            </option>
          ))}
        </select>
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Lautstärke: {Math.round(speech.volume * 100)} %</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={speech.volume}
          onChange={(event) => change({ volume: Number(event.target.value) })}
          aria-label="Lautstärke des Sprechers"
        />
      </label>

      <label className={styles.field}>
        <span className={styles.label}>Sprechtempo: {Math.round(speech.rate * 100)} %</span>
        <input
          type="range"
          min={0.6}
          max={1.6}
          step={0.05}
          value={speech.rate}
          onChange={(event) => change({ rate: Number(event.target.value) })}
          aria-label="Sprechtempo"
        />
      </label>

      <div>
        <button type="button" className={ui.button} onClick={test} data-testid="speech-test">
          Probe sprechen
        </button>
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.label}>Was angesagt wird</legend>
        {(Object.keys(SAY_LABELS) as SayKey[]).map((key) => (
          <label key={key} className={styles.check}>
            <input
              type="checkbox"
              checked={speech.say[key]}
              onChange={(event) => change({ say: { ...speech.say, [key]: event.target.checked } })}
            />
            {SAY_LABELS[key]}
          </label>
        ))}
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.label}>Wortlaut</legend>
        <p className={styles.hint}>
          Platzhalter: <code>{'{name}'}</code>, <code>{'{rest}'}</code>. Zahlen werden als Wörter
          gesprochen.
        </p>
        {(Object.keys(TEMPLATE_LABELS) as TemplateKey[]).map((key) => (
          <label key={key} className={styles.field}>
            <span className={styles.label}>{TEMPLATE_LABELS[key]}</span>
            <input
              className={ui.input}
              value={speech.templates[key]}
              maxLength={120}
              onChange={(event) =>
                change({ templates: { ...speech.templates, [key]: event.target.value } })
              }
              onBlur={(event) => {
                // An empty wording would silence the announcement; go back to the default.
                if (event.target.value.trim() === '') {
                  change({ templates: { ...speech.templates, [key]: DEFAULT_TEMPLATES[key] } });
                }
              }}
            />
          </label>
        ))}
        <div>
          <button
            type="button"
            className={ui.button}
            onClick={() => change({ templates: { ...DEFAULT_TEMPLATES } })}
          >
            Wortlaut zurücksetzen
          </button>
        </div>
      </fieldset>
    </section>
  );
}
