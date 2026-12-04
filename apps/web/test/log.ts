import { parseSegment, reduce, x01ConfigSchema } from '@willy-pally/engine';
import type { GameEvent, X01ConfigInput } from '@willy-pally/engine';
import type { MatchSnapshot } from '../src/audio/cues';

/** Builds a growing event log and exposes the match as the browser would receive it. */
export class Log {
  private events: GameEvent[] = [];
  private seq = 0;

  constructor(players = 2, config: X01ConfigInput = {}) {
    this.add({
      type: 'MatchCreated',
      config: x01ConfigSchema.parse(config),
      players: Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `S${i + 1}` })),
    });
  }

  private add(body: Record<string, unknown>): void {
    this.seq += 1;
    this.events.push({ ...body, seq: this.seq } as GameEvent);
  }

  dart(label: string): this {
    const segment = parseSegment(label);
    if (!segment) throw new Error(label);
    this.add({ type: 'DartThrown', segment, source: 'simulator' });
    return this;
  }

  darts(...labels: string[]): this {
    for (const label of labels) this.dart(label);
    return this;
  }

  clear(): this {
    this.add({ type: 'BoardCleared' });
    return this;
  }

  undo(targetSeq: number): this {
    this.add({ type: 'Undo', targetSeq });
    return this;
  }

  get lastSeq(): number {
    return this.seq;
  }

  match(id = 'm1'): MatchSnapshot {
    return { id, eventCount: this.events.length, state: reduce(this.events) };
  }
}
