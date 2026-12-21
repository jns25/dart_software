import type { MatchState } from '@willy-pally/engine';
import type { Player } from '@willy-pally/protocol';
import { useEffect, useMemo, useRef } from 'react';
import { COMPACT_FROM } from '../lib/format';
import { formatAverage, playerStats, recentTurnScores } from '../lib/stats';
import { RollingNumber } from './RollingNumber';
import styles from './PlayerList.module.css';

/** The last turn scores as a small line; the last point is marked. Needs at least three turns. */
function FormCurve({ scores }: { scores: number[] }) {
  const width = 56;
  const height = 24;
  const max = Math.max(60, ...scores);
  const points = scores.map((score, i) => [
    (i / (scores.length - 1)) * (width - 6) + 3,
    height - 3 - (score / max) * (height - 6),
  ]);
  const last = points[points.length - 1] as number[];
  return (
    <svg
      className={styles.spark}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Letzte Aufnahmen: ${scores.join(', ')}`}
      data-testid="form-curve"
    >
      <polyline points={points.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} />
      <circle cx={last[0]} cy={last[1]} r="2.4" />
    </svg>
  );
}

interface PlayerListProps {
  state: MatchState;
  players: Player[];
}

/**
 * All players of the match in throwing order. Up to 8 players get roomy rows, from 9 on the rows
 * shrink (no upper limit); the active player always scrolls into view.
 */
export function PlayerList({ state, players }: PlayerListProps) {
  const stats = useMemo(() => playerStats(state), [state]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const activeRow = useRef<HTMLLIElement>(null);
  const compact = state.players.length >= COMPACT_FROM;
  const order = state.legOrder;
  const activeIndex = order.indexOf(state.activePlayerId);
  const nextId =
    state.phase === 'finished' || order.length < 2
      ? null
      : (order[(activeIndex + 1) % order.length] ?? null);
  const nextName = nextId ? state.players.find((p) => p.id === nextId)?.name : null;
  const setsPlayed = state.config.setsToWin !== null;

  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [state.activePlayerId, state.legNo]);

  return (
    <div className={styles.wrap}>
      <ol className={`${styles.list} ${compact ? styles.compact : ''}`} aria-label="Spieler">
        {order.map((id) => {
          const info = state.players.find((p) => p.id === id);
          if (!info) return null;
          const lp = state.legPlayers[id];
          const s = stats[id];
          const active = id === state.activePlayerId && state.phase !== 'finished';
          const player = byId.get(id);
          const form = compact ? [] : recentTurnScores(state, id);
          const showForm = form.length >= 3;
          return (
            <li
              key={id}
              ref={active ? activeRow : undefined}
              className={`${styles.row} ${active ? styles.active : ''} ${
                lp?.finishedRank != null ? styles.done : ''
              } ${showForm ? styles.withForm : ''}`}
              style={{ ['--player' as string]: player?.color ?? 'var(--accent)' }}
              aria-current={active ? 'true' : undefined}
              data-testid="player-row"
              data-active={active}
            >
              <span className={styles.name}>{info.name}</span>
              {showForm && <FormCurve scores={form} />}
              <span className={styles.remaining} data-testid="remaining">
                <RollingNumber
                  value={lp?.remaining ?? info.startScore ?? state.config.startScore}
                />
              </span>
              <span className={styles.meta}>
                {lp?.finishedRank != null ? (
                  <strong className={styles.rank}>Platz {lp.finishedRank}</strong>
                ) : (
                  <>Ø {formatAverage(s?.average ?? null)}</>
                )}
                {!compact && (
                  <span className={styles.legs} title="Gewonnene Legs">
                    {setsPlayed ? `${s?.setsWon ?? 0} S · ` : ''}
                    {s?.legsWon ?? 0} L
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {nextName && state.phase !== 'finished' && (
        <p className={styles.next}>
          Als Nächstes: <strong>{nextName}</strong>
        </p>
      )}
    </div>
  );
}
