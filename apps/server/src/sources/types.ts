import type { EventEmitter } from 'node:events';
import type { DartSource, Point, Segment } from '@willy-pally/engine';

/** A dart as reported by a source, before it becomes a `DartThrown` event. */
export interface DartInput {
  segment: Segment;
  source: DartSource;
  /** Millimetres from the bull centre, x right, y up (see engine `geometry.ts`). */
  coords?: Point;
  receivedAt: string;
}

export interface SourceStatus {
  connected: boolean;
  lastMessageAt: string | null;
  /** Short human-readable state, shown in the connection panel. */
  detail: string;
}

export interface SourceEvents {
  dart: [DartInput];
  'board-cleared': [];
  /** The dummy game on the source side ended (e.g. round limit reached). */
  'source-game-ended': [];
  /** Connection state or last-message time changed. */
  status: [];
}

/** Anything that feeds darts into Willy Pally (PLAN.md §7). */
export interface ThrowSource extends EventEmitter<SourceEvents> {
  readonly kind: 'simulator' | 'darts-caller';
  readonly label: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): SourceStatus;
}
