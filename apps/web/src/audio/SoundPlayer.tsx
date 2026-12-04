import { useEffect, useRef } from 'react';
import { useSettings } from '../lib/settings';
import { useApp } from '../lib/socket';
import { nextCues } from './cues';
import type { CueTracker } from './cues';
import { audio, STANDARD_PACK, STANDARD_PACK_ID } from './manager';

/**
 * Renders nothing: turns match updates into sounds and keeps the audio manager in step with the
 * settings. Mounted once at the top of the app.
 */
export function SoundPlayer() {
  const match = useApp((s) => s.snapshot?.match ?? null);
  const pushToast = useApp((s) => s.pushToast);
  const muted = useSettings((s) => s.soundMuted);
  const volume = useSettings((s) => s.effectsVolume);
  const pack = useSettings((s) => s.soundPack);
  const tracker = useRef<CueTracker | null>(null);

  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    audio.configure({ muted, effectsVolume: volume });
  }, [muted, volume]);

  useEffect(() => {
    let current = true;
    if (pack === STANDARD_PACK_ID) {
      audio.setPack(STANDARD_PACK);
      return;
    }
    audio
      .loadPack(pack)
      .then((loaded) => {
        if (current) audio.setPack(loaded);
      })
      .catch((error: unknown) => {
        if (!current) return;
        audio.setPack(STANDARD_PACK);
        pushToast(
          'error',
          `${error instanceof Error ? error.message : 'Sound-Pack konnte nicht geladen werden'}. Es läuft das Standard-Pack.`,
        );
      });
    return () => {
      current = false;
    };
  }, [pack, pushToast]);

  useEffect(() => {
    if (!match) {
      tracker.current = null;
      return;
    }
    const { cues, tracker: next } = nextCues(tracker.current, match);
    tracker.current = next;
    for (const cue of cues) audio.play(cue.event, cue.delayMs);
  }, [match]);

  return null;
}
