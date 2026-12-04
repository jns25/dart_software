import { useCallback, useEffect, useState } from 'react';
import { Toasts } from './components/Toasts';
import { GameScreen } from './screens/GameScreen';
import { StartScreen } from './screens/StartScreen';
import { useSettings } from './lib/settings';
import { useApp } from './lib/socket';

type View = 'start' | 'game';

function readHash(): View | null {
  if (window.location.hash === '#/spiel') return 'game';
  if (window.location.hash === '#/') return 'start';
  return null;
}

function go(view: View): void {
  window.location.hash = view === 'game' ? '#/spiel' : '#/';
}

/** Tiny hash router plus the global look settings (mark colour, theme, text size). */
export function App() {
  const snapshot = useApp((s) => s.snapshot);
  const markColor = useSettings((s) => s.markColor);
  const theme = useSettings((s) => s.theme);
  const scale = useSettings((s) => s.scale);
  const [hashView, setHashView] = useState<View | null>(readHash);
  const [decided, setDecided] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--mark', markColor);
    root.style.setProperty('--scale', String(scale));
    root.dataset.theme = theme;
  }, [markColor, theme, scale]);

  useEffect(() => {
    const onHash = () => setHashView(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const match = snapshot?.match ?? null;
  const running =
    match !== null &&
    (match.state.phase === 'throwing' || match.state.phase === 'awaiting-takeout');

  // After the first snapshot: a running match reopens the game screen, anything else the start screen.
  useEffect(() => {
    if (decided || !snapshot) return;
    setDecided(true);
    if (running) go('game');
    else go('start');
  }, [decided, snapshot, running]);

  const leave = useCallback(() => go('start'), []);
  const started = useCallback(() => go('game'), []);

  const showGame = match !== null && match.state.phase !== 'aborted' && hashView === 'game';

  return (
    <>
      {showGame ? (
        <GameScreen snapshot={snapshot!} match={match} onLeave={leave} />
      ) : (
        <StartScreen snapshot={snapshot} onStarted={started} />
      )}
      <Toasts />
    </>
  );
}
