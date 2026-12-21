import type { MatchState } from '@willy-pally/engine';
import { useEffect, useId, useRef, useState } from 'react';
import { playerStats } from '../lib/stats';
import { Confetti } from './Confetti';
import styles from './Victory.module.css';
import ui from './ui.module.css';

interface VictoryProps {
  state: MatchState;
  /** Colour of the winner, from the player list. */
  color: string;
  onRematch: () => void;
  onNewGame: () => void;
  onUndo: () => void;
}

/** Counts up to `value` in a short animation (shows the final value at once with reduced motion). */
function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min((now - start) / 1100, 1);
      setShown(value * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown.toFixed(decimals).replace('.', ',')}</>;
}

function nameOf(state: MatchState, id: string): string {
  return state.players.find((p) => p.id === id)?.name ?? id;
}

/** The match is won: spotlight, confetti, the winner's highlights and the final ranking. */
export function Victory({ state, color, onRematch, onNewGame, onUndo }: VictoryProps) {
  const titleId = useId();
  const rematch = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    rematch.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const ranking =
    state.matchResult?.ranking ??
    state.players.map((p, i) => ({
      playerId: p.id,
      rank: i + 1,
      setsWon: state.setsWon[p.id] ?? 0,
      legsWon: state.totalLegsWon[p.id] ?? 0,
    }));
  const winnerId = state.matchResult?.winnerId ?? state.matchWinnerId ?? state.activePlayerId;
  const winner = nameOf(state, winnerId);
  const sets = state.config.setsToWin !== null;

  const own = state.turns.filter((t) => t.playerId === winnerId && t.darts.length > 0);
  const best = own.reduce((max, t) => Math.max(max, t.scored), 0);
  const maximums = own.filter((t) => t.scored === 180).length;
  const checkout = own
    .filter((t) => t.endReason === 'checkout')
    .reduce((max, t) => Math.max(max, t.scored), 0);
  const average = playerStats(state)[winnerId]?.average ?? null;

  const tiles: { label: string; node: React.ReactNode }[] = [
    {
      label: 'Durchschnitt',
      node: average === null ? '–' : <CountUp value={average} decimals={1} />,
    },
    { label: 'Beste Aufnahme', node: <CountUp value={best} /> },
    ...(checkout > 0 ? [{ label: 'Höchstes Finish', node: <CountUp value={checkout} /> }] : []),
    ...(maximums > 0 ? [{ label: '180er', node: <CountUp value={maximums} /> }] : []),
  ];

  return (
    <div className={styles.stage} style={{ ['--winner' as string]: color }}>
      <Confetti intensity="match" color={color} />
      <div className={styles.backdrop} aria-hidden="true">
        <div className={styles.rays} />
        <div className={styles.glow} />
      </div>
      <div className={styles.content} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <svg className={styles.cup} viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <linearGradient id={`${titleId}-gold`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff1a8" />
              <stop offset="0.55" stopColor="#ffc93c" />
              <stop offset="1" stopColor="#d98a12" />
            </linearGradient>
          </defs>
          <path d="M32 14h56v30c0 18-12 32-28 32S32 62 32 44z" fill={`url(#${titleId}-gold)`} />
          <path
            d="M32 22H14c0 20 8 32 22 36M88 22h18c0 20-8 32-22 36"
            fill="none"
            stroke="#f2a91c"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <rect x="54" y="74" width="12" height="16" fill="#e59a14" />
          <path d="M38 90h44l6 16H32z" fill={`url(#${titleId}-gold)`} />
          <path
            d="M44 22c0 20 4 34 14 44"
            stroke="#fff8d6"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.6"
            fill="none"
          />
        </svg>

        <h2 id={titleId} className={styles.title}>
          <span className={styles.name}>{winner}</span>{' '}
          <span className={styles.verb}>gewinnt das Spiel</span>
        </h2>

        <ul className={styles.tiles} aria-label={`Bilanz von ${winner}`}>
          {tiles.map((tile) => (
            <li key={tile.label}>
              <strong>{tile.node}</strong>
              <span>{tile.label}</span>
            </li>
          ))}
        </ul>

        <ol className={styles.ranking} data-testid="ranking">
          {ranking.map((entry, index) => (
            <li
              key={entry.playerId}
              className={entry.rank === 1 ? styles.first : undefined}
              style={{ animationDelay: `${0.5 + index * 0.08}s` }}
            >
              <span className={styles.place}>{entry.rank}</span>
              <span className={styles.rowName}>{nameOf(state, entry.playerId)}</span>
              <span className={styles.rowMeta}>
                {sets && `${entry.setsWon} Sätze · `}
                {entry.legsWon} Legs
              </span>
            </li>
          ))}
        </ol>

        <div className={styles.buttons}>
          <button
            ref={rematch}
            type="button"
            className={`${ui.button} ${ui.primary} ${ui.large}`}
            onClick={onRematch}
            data-testid="rematch"
          >
            Nochmal mit gleichen Einstellungen
          </button>
          <div className={styles.secondary}>
            <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={onNewGame}>
              Neues Spiel
            </button>
            <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={onUndo}>
              Letzten Dart zurücknehmen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
