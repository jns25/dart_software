import { EventEmitter } from 'node:events';
import { AutodartsCloudSource } from './autodarts-cloud';
import type { Diagnostics } from './autodarts-cloud';
import type { AutodartsCredentials } from './autodarts-cloud';
import { SimulatorSource } from './simulator';
import type { SourceEvents, SourceStatus, ThrowSource } from './types';

export interface SourceManagerOptions {
  initial: 'simulator' | 'autodarts';
  credentials: AutodartsCredentials | null;
  simulatorSeed?: number;
  /** Raw Autodarts messages, for the debug log. */
  onRaw?: (text: string) => void;
  /** Tests pass a fake source. */
  createAutodarts?: (credentials: AutodartsCredentials) => ThrowSource;
}

/**
 * The one throw source the rest of the server talks to. Behind it sit the simulator and the
 * Autodarts cloud; the settings switch between them and change the login while the server runs.
 */
export class SourceManager extends EventEmitter<SourceEvents> implements ThrowSource {
  private readonly simulatorSource: SimulatorSource;
  private autodarts: ThrowSource | null = null;
  private credentials: AutodartsCredentials | null;
  private choice: 'simulator' | 'autodarts';
  private running = false;
  private detach: (() => void) | null = null;

  constructor(private readonly options: SourceManagerOptions) {
    super();
    this.choice = options.initial;
    this.credentials = options.credentials;
    this.simulatorSource = new SimulatorSource({ seed: options.simulatorSeed });
    this.attach();
  }

  get kind(): 'simulator' | 'autodarts' {
    return this.choice;
  }

  get label(): string {
    return this.choice === 'simulator' ? 'Simulator' : 'Autodarts';
  }

  get active(): 'simulator' | 'autodarts' {
    return this.choice;
  }

  /** The simulator while it is the active source, otherwise undefined. */
  get simulator(): SimulatorSource | undefined {
    return this.choice === 'simulator' ? this.simulatorSource : undefined;
  }

  get currentCredentials(): AutodartsCredentials | null {
    return this.credentials;
  }

  /** Live view of the Autodarts messages; null when Autodarts is not the active source. */
  diagnostics(): Diagnostics | null {
    const current = this.choice === 'autodarts' ? this.current() : null;
    return current instanceof AutodartsCloudSource ? current.diagnostics() : null;
  }

  status(): SourceStatus {
    const current = this.current();
    if (current) return current.status();
    return {
      connected: false,
      lastMessageAt: null,
      detail: 'Zugangsdaten fehlen (Einstellungen → Wurfquelle)',
    };
  }

  async start(): Promise<void> {
    this.running = true;
    await this.current()?.start();
    this.emit('status');
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.simulatorSource.stop();
    await this.autodarts?.stop();
  }

  /** Switches the source; the old one is stopped, the new one started when the server is running. */
  async select(choice: 'simulator' | 'autodarts'): Promise<void> {
    if (choice === this.choice) return;
    await this.current()?.stop();
    this.choice = choice;
    this.attach();
    if (this.running) await this.current()?.start();
    this.emit('status');
  }

  /** Sets (or with null removes) the Autodarts login and reconnects if Autodarts is active. */
  async setCredentials(credentials: AutodartsCredentials | null): Promise<void> {
    const wasActive = this.choice === 'autodarts';
    if (wasActive) await this.autodarts?.stop();
    this.credentials = credentials;
    this.autodarts = null;
    if (wasActive) {
      this.attach();
      if (this.running) await this.current()?.start();
    }
    this.emit('status');
  }

  private current(): ThrowSource | null {
    if (this.choice === 'simulator') return this.simulatorSource;
    if (!this.credentials) return null;
    this.autodarts ??= this.options.createAutodarts
      ? this.options.createAutodarts(this.credentials)
      : new AutodartsCloudSource({
          credentials: this.credentials,
          onRaw: this.options.onRaw,
        });
    return this.autodarts;
  }

  /** Forwards the events of the active source. */
  private attach(): void {
    this.detach?.();
    this.detach = null;
    const source = this.current();
    if (!source) return;
    const onDart = (dart: SourceEvents['dart'][0]) => this.emit('dart', dart);
    const onCleared = () => this.emit('board-cleared');
    const onEnded = () => this.emit('source-game-ended');
    const onStatus = () => this.emit('status');
    source.on('dart', onDart);
    source.on('board-cleared', onCleared);
    source.on('source-game-ended', onEnded);
    source.on('status', onStatus);
    this.detach = () => {
      source.off('dart', onDart);
      source.off('board-cleared', onCleared);
      source.off('source-game-ended', onEnded);
      source.off('status', onStatus);
    };
  }
}
