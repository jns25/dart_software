import type { CommandInput, ServerMessage, Snapshot } from '@willy-pally/protocol';
import { create } from 'zustand';

export type LinkState = 'connecting' | 'open' | 'closed';

export interface Toast {
  id: number;
  kind: 'error' | 'info';
  text: string;
}

/** A command the server refused. `code` matches the server's error codes. */
export class CommandFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CommandFailure';
  }
}

interface AppStore {
  link: LinkState;
  snapshot: Snapshot | null;
  toasts: Toast[];
  /** Sends a command and resolves when the server acknowledged it. Failures also raise a toast. */
  send(command: CommandInput): Promise<void>;
  /** Reconnects now instead of waiting for the backoff timer. */
  reconnect(): void;
  dismissToast(id: number): void;
  pushToast(kind: Toast['kind'], text: string): void;
}

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30_000;

let socket: WebSocket | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let backoff = BACKOFF_START_MS;
let nextId = 1;
let nextToastId = 1;
const pending = new Map<string, { resolve: () => void; reject: (e: CommandFailure) => void }>();

export function socketUrl(location: Pick<Location, 'protocol' | 'host'> = window.location): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

function failPending(code: string, message: string): void {
  for (const entry of pending.values()) entry.reject(new CommandFailure(code, message));
  pending.clear();
}

export const useApp = create<AppStore>((set, get) => {
  function open(): void {
    if (socket && socket.readyState <= WebSocket.OPEN) return;
    set({ link: 'connecting' });
    const ws = new WebSocket(socketUrl());
    socket = ws;

    ws.onopen = () => {
      backoff = BACKOFF_START_MS;
      set({ link: 'open' });
    };
    ws.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return; // never crash on unknown input
      }
      if (message.type === 'state') {
        set({ snapshot: message.snapshot });
      } else if (message.type === 'ack') {
        pending.get(message.id)?.resolve();
        pending.delete(message.id);
      } else if (message.type === 'error') {
        const entry = message.id ? pending.get(message.id) : undefined;
        if (message.id) pending.delete(message.id);
        entry?.reject(new CommandFailure(message.code, message.message));
        if (!entry) get().pushToast('error', message.message);
      }
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      failPending('disconnected', 'Keine Verbindung zum Willy-Pally-Server');
      set({ link: 'closed' });
      clearTimeout(retryTimer);
      retryTimer = setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    };
  }

  // Connect as soon as the store is first used in the browser.
  if (typeof window !== 'undefined') queueMicrotask(open);

  return {
    link: 'connecting',
    snapshot: null,
    toasts: [],

    send(command) {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        const error = new CommandFailure('disconnected', 'Keine Verbindung zum Willy-Pally-Server');
        get().pushToast('error', error.message);
        return Promise.reject(error);
      }
      const id = String(nextId++);
      const ws = socket;
      return new Promise<void>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ ...command, id }));
      }).catch((error: unknown) => {
        if (error instanceof CommandFailure) get().pushToast('error', error.message);
        throw error;
      });
    },

    reconnect() {
      clearTimeout(retryTimer);
      backoff = BACKOFF_START_MS;
      if (socket) socket.close();
      socket = null;
      open();
    },

    pushToast(kind, text) {
      const id = nextToastId++;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
      setTimeout(() => get().dismissToast(id), 5000);
    },

    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },
  };
});

/** Fire-and-forget: the failure toast is already raised by `send`, so the rejection is dropped. */
export function fire(command: CommandInput): void {
  useApp
    .getState()
    .send(command)
    .catch(() => undefined);
}
