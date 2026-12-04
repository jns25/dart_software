import { useEffect, useRef, useState } from 'react';
import { Confetti } from '../components/Confetti';
import { useSettings } from '../lib/settings';
import { useApp } from '../lib/socket';
import { nextAnnouncements } from './announce';
import { nextCues } from './cues';
import type { CueTracker } from './cues';
import { audio, STANDARD_PACK, STANDARD_PACK_ID } from './manager';
import { announcer } from './speech';

/**
 * Renders nothing but the confetti for a 180: turns match updates into sounds and keeps the audio manager in step with the
 * settings. Mounted once at the top of the app.
 */
export function SoundPlayer() {
  const match = useApp((s) => s.snapshot?.match ?? null);
  const pushToast = useApp((s) => s.pushToast);
  const muted = useSettings((s) => s.soundMuted);
  const volume = useSettings((s) => s.effectsVolume);
  const pack = useSettings((s) => s.soundPack);
  const speech = useSettings((s) => s.speech);
  const players = useApp((s) => s.snapshot?.players);
  const tracker = useRef<CueTracker | null>(null);
  // Counts the 180s of this session; each one shows its own confetti for a few seconds.
  const [maximums, setMaximums] = useState(0);
  const [showConfetti, setShowConfetti] = useState(false);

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

  // The announcer reads these when a match update arrives; a ref keeps them out of the dependencies,
  // so changing a setting never re-announces the current state.
  const speechRef = useRef({ speech, muted, players });
  speechRef.current = { speech, muted, players };

  useEffect(() => {
    if (!match) {
      tracker.current = null;
      announcer.cancel();
      return;
    }
    const previous = tracker.current;
    if (previous && previous.matchId !== match.id) announcer.cancel();
    const { cues, tracker: next } = nextCues(previous, match);
    tracker.current = next;
    for (const cue of cues) audio.play(cue.event, cue.delayMs);
    if (cues.some((cue) => cue.event === 'oneEightyCheer')) {
      setMaximums((n) => n + 1);
      setShowConfetti(true);
    }

    const current = speechRef.current;
    if (!current.muted) {
      const names = new Map((current.players ?? []).map((p) => [p.id, p.callName]));
      const lines = nextAnnouncements(previous, match, { names, speech: current.speech });
      announcer.say(lines, current.speech);
    }
  }, [match]);

  useEffect(() => {
    if (muted || !speech.enabled) announcer.cancel();
  }, [muted, speech.enabled]);

  useEffect(() => {
    if (!showConfetti) return;
    const timer = setTimeout(() => setShowConfetti(false), 4600);
    return () => clearTimeout(timer);
  }, [showConfetti, maximums]);

  return showConfetti ? <Confetti key={maximums} intensity="maximum" /> : null;
}
