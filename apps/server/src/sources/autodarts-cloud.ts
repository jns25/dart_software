import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { parseAutodartsMessage } from './autodarts-messages';
import type { SourceEvents, SourceStatus, ThrowSource } from './types';

export interface AutodartsCredentials {
  email: string;
  password: string;
  boardId: string;
}

const AUTH_BASE = 'https://api.autodarts.com/auth/v1';
const BUS_BASE = 'https://play.ws.autodarts.com/ms/v0';
const CLIENT_ID = 'autodarts-play';

/** The little of `ws` that the source uses; tests pass a fake. */
export interface SocketLike {
  on(event: 'open' | 'close', listener: () => void): unknown;
  on(event: 'message', listener: (data: Buffer | string) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  send(data: string): void;
  close(): void;
}

export interface AutodartsOptions {
  credentials: AutodartsCredentials;
  fetch?: typeof fetch;
  createSocket?: (url: string) => SocketLike;
  now?: () => Date;
  /** Every raw bus message as text, for the debug log. */
  onRaw?: (text: string) => void;
  /** First and largest wait before a new attempt, in ms. */
  retry?: { firstMs: number; maxMs: number };
}

export type MessageKind = 'wurf' | 'takeout' | 'spiel' | 'ignoriert' | 'kein JSON';

export interface Diagnostics {
  counts: { messages: number; throws: number; takeouts: number; ignored: number };
  /** Newest last. */
  recent: { at: string; kind: MessageKind; text: string }[];
}

const RECENT_MAX = 30;

interface Tokens {
  access: string;
  refresh: string;
  expiresInS: number;
}

/**
 * Throws from the Autodarts cloud, with a login of its own (no darts-caller needed). Keeps the
 * connection up (token refresh, reconnect with growing waits) and reports darts and "board emptied".
 *
 * Autodarts' own numbering of darts and players is ignored: only the segments are used, each once
 * (see CLAUDE.md rule 2).
 */
export class AutodartsCloudSource extends EventEmitter<SourceEvents> implements ThrowSource {
  readonly kind = 'autodarts';
  readonly label = 'Autodarts';
  private readonly http: typeof fetch;
  private readonly open: (url: string) => SocketLike;
  private readonly now: () => Date;
  private readonly retry: { firstMs: number; maxMs: number };

  private running = false;
  private connected = false;
  private detail = 'Nicht gestartet';
  private lastMessageAt: string | null = null;
  private tokens: Tokens | null = null;
  private socket: SocketLike | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private waitMs: number;
  private subscribedMatch: string | null = null;
  private readonly seen = new Set<string>();
  /** A dart came in since the last takeout: only then does "takeout finished" mean something. */
  private dartsOnBoard = false;
  private readonly counts = { messages: 0, throws: 0, takeouts: 0, ignored: 0 };
  private readonly recent: Diagnostics['recent'] = [];

  constructor(private readonly options: AutodartsOptions) {
    super();
    this.http = options.fetch ?? fetch;
    this.open = options.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.now = options.now ?? (() => new Date());
    this.retry = options.retry ?? { firstMs: 3000, maxMs: 60_000 };
    this.waitMs = this.retry.firstMs;
  }

  status(): SourceStatus {
    return { connected: this.connected, lastMessageAt: this.lastMessageAt, detail: this.detail };
  }

  /** What came in lately, for the live view in the settings. */
  diagnostics(): Diagnostics {
    return { counts: { ...this.counts }, recent: [...this.recent] };
  }

  private note(kind: MessageKind, text: string): void {
    this.counts.messages += 1;
    if (kind === 'wurf') this.counts.throws += 1;
    else if (kind === 'takeout') this.counts.takeouts += 1;
    else if (kind === 'ignoriert' || kind === 'kein JSON') this.counts.ignored += 1;
    this.recent.push({ at: this.lastMessageAt ?? '', kind, text: text.slice(0, 600) });
    if (this.recent.length > RECENT_MAX) this.recent.shift();
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.running = false;
    clearTimeout(this.refreshTimer);
    clearTimeout(this.retryTimer);
    this.socket?.close();
    this.socket = null;
    this.setState(false, 'Getrennt');
  }

  private setState(connected: boolean, detail: string): void {
    this.connected = connected;
    this.detail = detail;
    this.emit('status');
  }

  private async post(url: string, body: unknown, token?: string): Promise<Record<string, unknown>> {
    const response = await this.http(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  private readTokens(data: Record<string, unknown>): Tokens {
    const access = data.access_token;
    const refresh = data.refresh_token;
    if (typeof access !== 'string' || typeof refresh !== 'string') {
      throw new Error('Antwort ohne Token');
    }
    const expires = typeof data.expires_in === 'number' ? data.expires_in : 900;
    return { access, refresh, expiresInS: expires };
  }

  private async login(): Promise<void> {
    const { email, password } = this.options.credentials;
    try {
      this.tokens = this.readTokens(
        await this.post(`${AUTH_BASE}/login`, { username: email, password, client_id: CLIENT_ID }),
      );
    } catch (error) {
      throw new Error(`Anmeldung bei Autodarts fehlgeschlagen (${errorText(error)})`, {
        cause: error,
      });
    }
    this.scheduleRefresh();
  }

  /** Renews the token at 80 % of its lifetime; logs in again if that fails. */
  private scheduleRefresh(): void {
    clearTimeout(this.refreshTimer);
    if (!this.tokens) return;
    this.refreshTimer = setTimeout(() => {
      if (!this.running || !this.tokens) return;
      this.post(`${AUTH_BASE}/refresh`, {
        refresh_token: this.tokens.refresh,
        client_id: CLIENT_ID,
      })
        .then((data) => {
          this.tokens = this.readTokens(data);
          this.scheduleRefresh();
        })
        .catch(() => this.login().catch(() => this.socket?.close()));
    }, this.tokens.expiresInS * 800);
  }

  private async connect(): Promise<void> {
    if (!this.running) return;
    this.setState(false, 'Verbinde mit Autodarts …');
    try {
      await this.login();
      const ticket = await this.post(`${BUS_BASE}/tickets`, {}, this.tokens?.access);
      const code = typeof ticket.code === 'string' ? ticket.code : '';
      const url = `wss://play.ws.autodarts.com/ms/v0/subscribe${code ? `?code=${encodeURIComponent(code)}` : ''}`;
      this.attach(this.open(url));
    } catch (error) {
      this.scheduleReconnect(errorText(error));
    }
  }

  private attach(socket: SocketLike): void {
    this.socket = socket;
    socket.on('open', () => {
      const board = this.options.credentials.boardId;
      for (const topic of ['events', 'state', 'matches']) {
        socket.send(
          JSON.stringify({
            type: 'subscribe',
            channel: 'autodarts.boards',
            topic: `${board}.${topic}`,
          }),
        );
      }
      this.waitMs = this.retry.firstMs;
      this.subscribedMatch = null;
      this.setState(true, 'Verbunden mit Autodarts');
    });
    socket.on('message', (data) => this.onMessage(socket, data.toString()));
    socket.on('error', () => {
      /* the close event follows and triggers the reconnect */
    });
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.running) this.scheduleReconnect('Verbindung verloren');
    });
  }

  private scheduleReconnect(reason: string): void {
    if (!this.running) return;
    clearTimeout(this.refreshTimer);
    const seconds = Math.round(this.waitMs / 1000);
    this.setState(false, `${reason}. Neuer Versuch in ${seconds} s`);
    this.retryTimer = setTimeout(() => void this.connect(), this.waitMs);
    this.waitMs = Math.min(this.waitMs * 2, this.retry.maxMs);
  }

  private onMessage(socket: SocketLike, text: string): void {
    this.lastMessageAt = this.now().toISOString();
    this.options.onRaw?.(text);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      this.note('kein JSON', text);
      return; // not JSON: nothing for us
    }
    const parsed = parseAutodartsMessage(json);
    const meaningful = parsed.filter((m) => m.type !== 'ignored');
    const first = meaningful[0];
    this.note(
      !first
        ? 'ignoriert'
        : meaningful.some((m) => m.type === 'throw')
          ? 'wurf'
          : first.type === 'takeout-started' || first.type === 'takeout-finished'
            ? 'takeout'
            : 'spiel',
      text,
    );
    for (const message of parsed) {
      switch (message.type) {
        case 'throw':
          if (this.seen.has(message.id)) break;
          this.seen.add(message.id);
          if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value as string);
          this.dartsOnBoard = true;
          if (this.connected) this.detail = 'Verbunden mit Autodarts';
          this.emit('dart', {
            segment: message.segment,
            source: 'autodarts',
            receivedAt: this.lastMessageAt,
          });
          break;
        case 'takeout-finished':
          // One takeout empties the board once, however many messages announce it.
          if (!this.dartsOnBoard) break;
          this.dartsOnBoard = false;
          this.emit('board-cleared');
          break;
        case 'match-started':
          // The dummy game of Autodarts: follow its throws too (the board topic is the main path).
          if (this.subscribedMatch !== message.matchId) {
            this.subscribedMatch = message.matchId;
            socket.send(
              JSON.stringify({
                type: 'subscribe',
                channel: 'autodarts.matches',
                topic: `${message.matchId}.state`,
              }),
            );
          }
          break;
        case 'match-ended':
          if (this.subscribedMatch === message.matchId) {
            socket.send(
              JSON.stringify({
                type: 'unsubscribe',
                channel: 'autodarts.matches',
                topic: `${message.matchId}.state`,
              }),
            );
            this.subscribedMatch = null;
          }
          this.detail =
            'Verbunden, aber das Autodarts-Spiel ist zu Ende. Würfe kommen eventuell nicht mehr an';
          this.emit('source-game-ended');
          break;
        default:
          break;
      }
    }
    this.emit('status');
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
