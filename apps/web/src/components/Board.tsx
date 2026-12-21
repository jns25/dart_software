import {
  BOARD_RADII,
  BOARD_SECTOR_ORDER,
  segmentAtPoint,
  segmentCenter,
  segmentsEqual,
} from '@willy-pally/engine';
import type { Point, Segment } from '@willy-pally/engine';
import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { dartLabel, dartName } from '../lib/format';
import styles from './Board.module.css';

export interface BoardDart {
  id: number;
  segment: Segment;
  /** Exact hit position in mm; without it the marker sits in the middle of the segment. */
  coords?: Point;
  /** Thrown after the turn ended (not scored). */
  extra?: boolean;
}

interface BoardProps {
  /** Darts of the current turn: numbered markers; the last one also lights up its field. */
  darts: BoardDart[];
  /** Clicking the board reports where it was hit. */
  onPick?: (segment: Segment, point: Point) => void;
  /** Accessible name, e.g. "Dartscheibe". */
  label?: string;
  /** Statistics view: hits per field ("20:T", "25:DB", …); fields glow by how often they were hit. */
  heat?: Record<string, number>;
  /** The finish still possible: these fields glow green so the target can be seen on the board. */
  guide?: Segment[];
}

const VIEW = 215;
const SECTOR_DEG = 18;

/** Point at `radius` mm and `deg` degrees clockwise from the top, as SVG coordinates (y down). */
function polar(radius: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [radius * Math.sin(rad), -radius * Math.cos(rad)];
}

const f = (n: number) => n.toFixed(2);

/** Annular sector between two radii, centred on `centreDeg` and 18° wide. */
function ringPath(inner: number, outer: number, centreDeg: number): string {
  const a1 = centreDeg - SECTOR_DEG / 2;
  const a2 = centreDeg + SECTOR_DEG / 2;
  const [ox1, oy1] = polar(outer, a1);
  const [ox2, oy2] = polar(outer, a2);
  const [ix2, iy2] = polar(inner, a2);
  const [ix1, iy1] = polar(inner, a1);
  return (
    `M${f(ox1)} ${f(oy1)}A${outer} ${outer} 0 0 1 ${f(ox2)} ${f(oy2)}` +
    `L${f(ix2)} ${f(iy2)}A${inner} ${inner} 0 0 0 ${f(ix1)} ${f(iy1)}Z`
  );
}

interface Field {
  segment: Segment;
  d: string;
  fill: 'black' | 'cream' | 'red' | 'green';
  /** Which part of a single sector this is (the board has an inner and an outer single area). */
  area: 'inner' | 'outer' | 'triple' | 'double';
}

const FIELDS: Field[] = [];
const NUMBERS: Array<{ n: number; x: number; y: number }> = [];

BOARD_SECTOR_ORDER.forEach((sector, index) => {
  const deg = index * SECTOR_DEG;
  const dark = index % 2 === 0;
  const single = dark ? 'black' : 'cream';
  const special = dark ? 'red' : 'green';
  const { singleBull, tripleInner, tripleOuter, doubleInner, doubleOuter } = BOARD_RADII;
  FIELDS.push(
    {
      segment: { sector, ring: 'S' },
      d: ringPath(singleBull, tripleInner, deg),
      fill: single,
      area: 'inner',
    },
    {
      segment: { sector, ring: 'T' },
      d: ringPath(tripleInner, tripleOuter, deg),
      fill: special,
      area: 'triple',
    },
    {
      segment: { sector, ring: 'S' },
      d: ringPath(tripleOuter, doubleInner, deg),
      fill: single,
      area: 'outer',
    },
    {
      segment: { sector, ring: 'D' },
      d: ringPath(doubleInner, doubleOuter, deg),
      fill: special,
      area: 'double',
    },
  );
  const [x, y] = polar(188, deg);
  NUMBERS.push({ n: sector, x, y });
});

/** The field(s) to light up for a hit: the exact area if the position is known, else the outer one. */
function hitFields(dart: BoardDart): Field[] {
  const seg = dart.segment;
  if (seg.ring === 'S') {
    const radius = dart.coords ? Math.hypot(dart.coords.x, dart.coords.y) : Infinity;
    const area =
      radius < (BOARD_RADII.tripleInner + BOARD_RADII.tripleOuter) / 2 ? 'inner' : 'outer';
    return FIELDS.filter(
      (fl) => fl.segment.sector === seg.sector && fl.segment.ring === 'S' && fl.area === area,
    );
  }
  return FIELDS.filter((fl) => segmentsEqual(fl.segment, seg));
}

function toSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number): Point | null {
  const matrix = svg.getScreenCTM();
  if (!matrix) return null;
  const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: p.x, y: -p.y }; // back to board coordinates: y up
}

/**
 * Dartboard drawn from code (PLAN.md §3.6). Clicking reports the hit position; the darts of the
 * current turn show as numbered markers and the latest one lights up its field with a short pulse.
 */
export function Board({ darts, onPick, label = 'Dartscheibe', heat, guide }: BoardProps) {
  const heatMax = heat ? Math.max(1, ...Object.values(heat)) : 1;
  const warmth = (key: string) => {
    const count = heat?.[key] ?? 0;
    return count === 0 ? 0 : 0.25 + 0.7 * (count / heatMax);
  };
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<Segment | null>(null);
  const interactive = onPick !== undefined;
  const last = darts.length > 0 ? (darts[darts.length - 1] as BoardDart) : null;
  const lit = useMemo(() => (last ? hitFields(last) : []), [last]);
  const guideFields = useMemo(
    () => (guide ? FIELDS.filter((fl) => guide.some((g) => segmentsEqual(fl.segment, g))) : []),
    [guide],
  );
  const hovered = useMemo(
    () => (hover ? FIELDS.filter((fl) => segmentsEqual(fl.segment, hover)) : []),
    [hover],
  );

  function pointFrom(event: PointerEvent<SVGSVGElement>): Point | null {
    return svgRef.current ? toSvgPoint(svgRef.current, event.clientX, event.clientY) : null;
  }

  return (
    <svg
      ref={svgRef}
      className={`${styles.board} ${interactive ? styles.interactive : ''}`}
      viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
      role={interactive ? 'group' : 'img'}
      aria-label={label}
      data-testid="board"
      onPointerMove={
        interactive
          ? (event) => {
              const point = pointFrom(event);
              setHover(point ? segmentAtPoint(point) : null);
            }
          : undefined
      }
      onPointerLeave={interactive ? () => setHover(null) : undefined}
      onClick={
        interactive
          ? (event) => {
              const point = pointFrom(event as unknown as PointerEvent<SVGSVGElement>);
              if (point) onPick(segmentAtPoint(point), point);
            }
          : undefined
      }
    >
      <circle r={205} className={styles.surround} />
      {FIELDS.map((field, i) => (
        <path key={i} d={field.d} className={`${styles.field} ${styles[field.fill]}`} />
      ))}
      <circle r={BOARD_RADII.singleBull} className={`${styles.field} ${styles.green}`} />
      <circle r={BOARD_RADII.doubleBull} className={`${styles.field} ${styles.red}`} />

      {heat && (
        <g data-testid="board-heat" pointerEvents="none">
          {FIELDS.map((field, i) => {
            const opacity = warmth(`${field.segment.sector}:${field.segment.ring}`);
            return opacity === 0 ? null : (
              <path key={`heat${i}`} d={field.d} className={styles.heat} fillOpacity={opacity} />
            );
          })}
          {warmth('25:SB') > 0 && (
            <circle
              r={BOARD_RADII.singleBull}
              className={styles.heat}
              fillOpacity={warmth('25:SB')}
            />
          )}
          {warmth('25:DB') > 0 && (
            <circle
              r={BOARD_RADII.doubleBull}
              className={styles.heat}
              fillOpacity={warmth('25:DB')}
            />
          )}
        </g>
      )}

      {guide && guide.length > 0 && (
        <g data-testid="board-guide" pointerEvents="none">
          {guideFields.map((field, i) => (
            <path key={`g${i}`} d={field.d} className={styles.guide} />
          ))}
          {guide.some((g) => g.ring === 'SB') && (
            <circle r={BOARD_RADII.singleBull} className={styles.guide} />
          )}
          {guide.some((g) => g.ring === 'DB') && (
            <circle r={BOARD_RADII.doubleBull} className={styles.guide} />
          )}
        </g>
      )}

      {NUMBERS.map(({ n, x, y }) => (
        <text
          key={n}
          x={x}
          y={y}
          className={styles.number}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {n}
        </text>
      ))}

      {hovered.map((field, i) => (
        <path key={`h${i}`} d={field.d} className={styles.hover} />
      ))}
      {hover && (hover.ring === 'SB' || hover.ring === 'DB') && (
        <circle
          r={hover.ring === 'DB' ? BOARD_RADII.doubleBull : BOARD_RADII.singleBull}
          className={styles.hover}
        />
      )}

      {last && (
        <g
          key={last.id}
          className={styles.lit}
          data-testid="hit-field"
          data-segment={dartLabel(last.segment)}
        >
          {lit.map((field, i) => (
            <path key={i} d={field.d} className={styles.hit} />
          ))}
          {last.segment.ring === 'SB' && (
            <circle r={BOARD_RADII.singleBull} className={styles.hit} />
          )}
          {last.segment.ring === 'DB' && (
            <circle r={BOARD_RADII.doubleBull} className={styles.hit} />
          )}
          {last.segment.ring === 'MISS' && (
            <circle r={BOARD_RADII.doubleOuter + 3} className={styles.missRing} />
          )}
          {last.segment.ring !== 'MISS' && (
            <circle
              cx={f((last.coords ?? segmentCenter(last.segment)).x)}
              cy={f(-(last.coords ?? segmentCenter(last.segment)).y)}
              r={7}
              className={styles.ripple}
            />
          )}
        </g>
      )}

      {darts.map((dart, index) => {
        const position = dart.coords ?? segmentCenter(dart.segment);
        return (
          <g
            key={dart.id}
            transform={`translate(${f(position.x)} ${f(-position.y)})`}
            className={`${styles.marker} ${dart.extra ? styles.extra : ''}`}
            data-testid="dart-marker"
          >
            <circle r={8.5} />
            <text textAnchor="middle" dominantBaseline="central">
              {index + 1}
            </text>
          </g>
        );
      })}

      {interactive && hover && (
        <text
          x={0}
          y={VIEW - 4}
          textAnchor="middle"
          className={styles.hoverLabel}
          data-testid="hover-label"
        >
          {dartName(hover)}
        </text>
      )}
    </svg>
  );
}
