import { EventEmitter } from 'node:events';
import { mulberry32, segmentAtPoint, segmentCenter } from '@willy-pally/engine';
import type { Point, Segment } from '@willy-pally/engine';
import type { SourceEvents, SourceStatus, ThrowSource } from './types';

export interface SimulatorOptions {
  /** Seed for the random throws; makes simulated games reproducible. */
  seed?: number;
  now?: () => Date;
}

/**
 * Fake board for development and end-to-end tests: darts are fed in by hand (click on the board,
 * keyboard) or thrown at a target with Gaussian scatter. Counts as "connected" while running.
 */
export class SimulatorSource extends EventEmitter<SourceEvents> implements ThrowSource {
  readonly kind = 'simulator';
  readonly label = 'Simulator';
  private running = false;
  private lastMessageAt: string | null = null;
  private readonly rng: () => number;
  private readonly now: () => Date;

  constructor(options: SimulatorOptions = {}) {
    super();
    this.rng = mulberry32(options.seed ?? Date.now());
    this.now = options.now ?? (() => new Date());
  }

  async start(): Promise<void> {
    this.running = true;
    this.emit('status');
  }

  async stop(): Promise<void> {
    this.running = false;
    this.emit('status');
  }

  status(): SourceStatus {
    return {
      connected: this.running,
      lastMessageAt: this.lastMessageAt,
      detail: this.running ? 'Simulator aktiv' : 'Simulator gestoppt',
    };
  }

  /** A dart that lands exactly in the given segment. */
  throwSegment(segment: Segment): void {
    this.emitDart(segment, segmentCenter(segment));
  }

  /** A dart at an exact board position. */
  throwAtPoint(point: Point): void {
    this.emitDart(segmentAtPoint(point), point);
  }

  /** A dart aimed at the middle of `aim`, scattered by `sigmaMm` (standard deviation in mm). */
  throwAimed(aim: Segment, sigmaMm: number): void {
    const centre = segmentCenter(aim);
    this.throwAtPoint({
      x: centre.x + this.gaussian() * sigmaMm,
      y: centre.y + this.gaussian() * sigmaMm,
    });
  }

  /** The player emptied the board. */
  takeout(): void {
    if (!this.running) return;
    this.touch();
    this.emit('board-cleared');
  }

  private emitDart(segment: Segment, coords: Point): void {
    if (!this.running) return;
    this.touch();
    this.emit('dart', {
      segment,
      source: 'simulator',
      coords: { x: round1(coords.x), y: round1(coords.y) },
      receivedAt: this.lastMessageAt as string,
    });
  }

  private touch(): void {
    this.lastMessageAt = this.now().toISOString();
    this.emit('status');
  }

  /** Standard normal via Box–Muller. */
  private gaussian(): number {
    const u = Math.max(this.rng(), Number.EPSILON);
    const v = this.rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
