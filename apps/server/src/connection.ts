import { EventEmitter } from 'node:events';
import type { ThrowSource } from './sources/types';

export type ConnectionLevel = 'green' | 'yellow' | 'red';

export interface ConnectionComponent {
  id: string;
  label: string;
  connected: boolean;
  detail: string;
  lastMessageAt: string | null;
}

export interface ConnectionView {
  level: ConnectionLevel;
  components: ConnectionComponent[];
  /** "Spiel starten" is only allowed on green (PLAN.md §3.1). */
  canStart: boolean;
  /** Why starting is blocked, for the tooltip. */
  reason: string | null;
}

/**
 * Collapses the state of all throw sources into the traffic light of PLAN.md §3.1.
 * Board-Manager ping and the "no message for X minutes" rule follow with the darts-caller adapter.
 */
export class ConnectionMonitor extends EventEmitter<{ change: [] }> {
  constructor(private readonly sources: readonly ThrowSource[]) {
    super();
    for (const source of sources) source.on('status', () => this.emit('change'));
  }

  view(): ConnectionView {
    const components: ConnectionComponent[] = this.sources.map((source) => {
      const status = source.status();
      return {
        id: source.kind,
        label: source.label,
        connected: status.connected,
        detail: status.detail,
        lastMessageAt: status.lastMessageAt,
      };
    });
    const connected = components.filter((c) => c.connected).length;
    const level: ConnectionLevel =
      components.length > 0 && connected === components.length
        ? 'green'
        : connected === 0
          ? 'red'
          : 'yellow';
    const missing = components.filter((c) => !c.connected).map((c) => c.label);
    return {
      level,
      components,
      canStart: level === 'green',
      reason:
        level === 'green'
          ? null
          : components.length === 0
            ? 'Keine Wurfquelle konfiguriert'
            : `Nicht verbunden: ${missing.join(', ')}`,
    };
  }
}
