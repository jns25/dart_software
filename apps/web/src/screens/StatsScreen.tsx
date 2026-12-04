import { useEffect, useState } from 'react';
import type { Player } from '@willy-pally/protocol';
import { Board } from '../components/Board';
import ui from '../components/ui.module.css';
import { formatAverage } from '../lib/stats';
import styles from './StatsScreen.module.css';

type Range = 'all' | '30d' | '7d' | 'today';

const RANGES: { value: Range; label: string }[] = [
  { value: 'all', label: 'Alles' },
  { value: '30d', label: '30 Tage' },
  { value: '7d', label: '7 Tage' },
  { value: 'today', label: 'Heute' },
];

interface Report {
  matches: number;
  wins: number;
  legsWon: number;
  darts: number;
  average: number | null;
  firstNine: number | null;
  highestTurn: number;
  highestFinish: number;
  count100: number;
  count140: number;
  count180: number;
  doubleAttempts: number;
  doubleHits: number;
  doubleRate: number | null;
  trend: { matchId: string; startedAt: string; average: number }[];
  heat: Record<string, number>;
  misses: number;
}

const percent = (value: number | null) => (value === null ? '–' : `${Math.round(value * 100)} %`);

/** Average per match as a line; the label of the first and last match sit under the axis. */
function TrendChart({ trend }: { trend: Report['trend'] }) {
  if (trend.length === 0) return <p className={styles.empty}>Noch kein Spiel im Zeitraum.</p>;
  const width = 560;
  const height = 180;
  const pad = { left: 36, right: 12, top: 12, bottom: 26 };
  const top = Math.max(60, Math.ceil(Math.max(...trend.map((t) => t.average)) / 20) * 20);
  const x = (i: number) =>
    trend.length === 1
      ? (width + pad.left - pad.right) / 2
      : pad.left + (i / (trend.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) => pad.top + (1 - value / top) * (height - pad.top - pad.bottom);
  const points = trend.map((t, i) => `${x(i).toFixed(1)},${y(t.average).toFixed(1)}`).join(' ');
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={styles.chart}
      role="img"
      aria-label="Average pro Spiel"
      data-testid="stats-trend"
    >
      {[0, top / 2, top].map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(tick)}
            y2={y(tick)}
            className={styles.grid}
          />
          <text
            x={pad.left - 6}
            y={y(tick)}
            className={styles.tick}
            textAnchor="end"
            dominantBaseline="central"
          >
            {Math.round(tick)}
          </text>
        </g>
      ))}
      {trend.length > 1 && <polyline points={points} className={styles.line} />}
      {trend.map((t, i) => (
        <circle key={t.matchId} cx={x(i)} cy={y(t.average)} r={4} className={styles.dot}>
          <title>{`${date(t.startedAt)}: ${formatAverage(t.average)}`}</title>
        </circle>
      ))}
      <text
        x={x(0)}
        y={height - 6}
        className={styles.tick}
        textAnchor={trend.length === 1 ? 'middle' : 'start'}
      >
        {date(trend[0]!.startedAt)}
      </text>
      {trend.length > 1 && (
        <text x={x(trend.length - 1)} y={height - 6} className={styles.tick} textAnchor="end">
          {date(trend[trend.length - 1]!.startedAt)}
        </text>
      )}
    </svg>
  );
}

function Figure({ label, value, id }: { label: string; value: string; id: string }) {
  return (
    <div className={styles.figure} data-testid={`stat-${id}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Statistics of one player, worked out from the stored darts (PLAN.md §3.11). */
export function StatsScreen({ onBack }: { onBack: () => void }) {
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [range, setRange] = useState<Range>('all');
  const [simulator, setSimulator] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/players')
      .then((response) => response.json() as Promise<Player[]>)
      .then((list) => {
        setPlayers(list);
        setPlayerId((current) => current || list[0]?.id || '');
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (!playerId) return;
    let alive = true;
    setReport(null);
    fetch(
      `/api/players/${encodeURIComponent(playerId)}/stats?range=${range}&simulator=${simulator ? 1 : 0}`,
    )
      .then((response) => {
        if (!response.ok) throw new Error('stats');
        return response.json() as Promise<Report>;
      })
      .then((data) => alive && setReport(data))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [playerId, range, simulator]);

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={ui.button} onClick={onBack} data-testid="stats-back">
          Zurück
        </button>
        <h1 className={styles.title}>Statistik</h1>
      </header>

      <main className={styles.content}>
        {failed ? (
          <p className={styles.empty}>Der Server ist nicht erreichbar.</p>
        ) : players === null ? null : players.length === 0 ? (
          <p className={styles.empty}>Noch keine Spieler angelegt.</p>
        ) : (
          <>
            <div className={styles.controls}>
              <label className={styles.control}>
                <span>Spieler</span>
                <select
                  className={ui.input}
                  value={playerId}
                  onChange={(event) => setPlayerId(event.target.value)}
                  data-testid="stats-player"
                >
                  {players.map((player) => (
                    <option key={player.id} value={player.id}>
                      {player.name}
                      {player.archivedAt ? ' (archiviert)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.control}>
                <span>Zeitraum</span>
                <div className={ui.segmented} role="group" aria-label="Zeitraum">
                  {RANGES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={range === option.value}
                      onClick={() => setRange(option.value)}
                      data-testid={`range-${option.value}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={simulator}
                  onChange={(event) => setSimulator(event.target.checked)}
                  data-testid="stats-simulator"
                />
                Simulator-Würfe mitzählen
              </label>
            </div>

            {report === null ? null : report.darts === 0 ? (
              <p className={styles.empty} data-testid="stats-empty">
                Keine Würfe im gewählten Zeitraum.
                {!simulator && ' Würfe aus dem Simulator zählen nur mit dem Haken oben.'}
              </p>
            ) : (
              <div className={styles.layout}>
                <section className={styles.panel} aria-labelledby="figures-title">
                  <h2 id="figures-title" className={styles.heading}>
                    Kennzahlen
                  </h2>
                  <dl className={styles.figures}>
                    <Figure
                      id="average"
                      label="3-Dart-Average"
                      value={formatAverage(report.average)}
                    />
                    <Figure id="first9" label="First 9" value={formatAverage(report.firstNine)} />
                    <Figure
                      id="matches"
                      label="Spiele"
                      value={`${report.wins} von ${report.matches} gewonnen`}
                    />
                    <Figure id="legs" label="Legs gewonnen" value={String(report.legsWon)} />
                    <Figure
                      id="finish"
                      label="Höchstes Finish"
                      value={report.highestFinish ? String(report.highestFinish) : '–'}
                    />
                    <Figure id="turn" label="Höchste Aufnahme" value={String(report.highestTurn)} />
                    <Figure
                      id="doubles"
                      label="Doppelquote"
                      value={`${percent(report.doubleRate)} (${report.doubleHits}/${report.doubleAttempts})`}
                    />
                    <Figure id="180" label="180er" value={String(report.count180)} />
                    <Figure id="140" label="140+" value={String(report.count140)} />
                    <Figure id="100" label="100+" value={String(report.count100)} />
                    <Figure id="darts" label="Darts geworfen" value={String(report.darts)} />
                  </dl>
                  <p className={styles.hint}>
                    Doppelquote: Würfe bei einem Rest von 2 bis 40 (gerade) oder 50, davon Treffer
                    zum Gewinn des Legs.
                  </p>
                </section>

                <section className={styles.panel} aria-labelledby="trend-title">
                  <h2 id="trend-title" className={styles.heading}>
                    Average pro Spiel
                  </h2>
                  <TrendChart trend={report.trend} />
                </section>

                <section className={styles.panel} aria-labelledby="heat-title">
                  <h2 id="heat-title" className={styles.heading}>
                    Wohin die Darts gehen
                  </h2>
                  <div className={styles.board}>
                    <Board darts={[]} heat={report.heat} label="Trefferverteilung" />
                  </div>
                  <p className={styles.hint}>
                    Je heller das Feld, desto öfter getroffen. Daneben: {report.misses} Darts.
                  </p>
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
