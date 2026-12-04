import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket } from 'ws';
import type { RawData } from 'ws';
import { CommandError } from './game-service';
import type { GameService } from './game-service';
import { commandSchema } from './protocol';
import type { ServerMessage } from './protocol';

const HEARTBEAT_MS = 30_000;
const MAX_PAYLOAD = 64 * 1024;

export interface WsHub {
  close(): Promise<void>;
  clientCount(): number;
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

/**
 * WebSocket endpoint `/ws`: sends the full snapshot on connect and after every change, and runs the
 * commands the browser sends. Bad input yields an error message, never a crash.
 */
export function attachWebSocket(
  server: Server,
  service: GameService,
  log: { error: (obj: unknown, msg: string) => void },
  heartbeatMs = HEARTBEAT_MS,
): WsHub {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
  });

  wss.on('connection', (socket: WebSocket) => {
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('error', (error) => log.error({ error }, 'WebSocket-Fehler'));
    send(socket, { type: 'state', snapshot: service.snapshot() });

    socket.on('message', (data: RawData) => {
      let raw: unknown;
      try {
        raw = JSON.parse(data.toString());
      } catch {
        send(socket, { type: 'error', code: 'bad-json', message: 'Ungültige Nachricht' });
        return;
      }
      const parsed = commandSchema.safeParse(raw);
      const requestId =
        typeof (raw as { id?: unknown } | null)?.id === 'string'
          ? (raw as { id: string }).id
          : undefined;
      if (!parsed.success) {
        send(socket, {
          type: 'error',
          id: requestId,
          code: 'bad-command',
          message: 'Ungültiger Befehl',
        });
        return;
      }
      try {
        service.execute(parsed.data);
        if (parsed.data.id) send(socket, { type: 'ack', id: parsed.data.id });
      } catch (error) {
        if (error instanceof CommandError) {
          send(socket, {
            type: 'error',
            id: parsed.data.id,
            code: error.code,
            message: error.message,
          });
        } else {
          log.error({ error }, 'Befehl fehlgeschlagen');
          send(socket, {
            type: 'error',
            id: parsed.data.id,
            code: 'internal',
            message: 'Interner Fehler',
          });
        }
      }
    });
  });

  const broadcast = () => {
    const message = JSON.stringify({
      type: 'state',
      snapshot: service.snapshot(),
    } satisfies ServerMessage);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(message);
    }
  };
  service.on('change', broadcast);

  // Drop connections that stopped answering pings (closed laptop lid, lost Wi-Fi).
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!alive.has(client)) {
        client.terminate();
        continue;
      }
      alive.delete(client);
      client.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  return {
    clientCount: () => wss.clients.size,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        service.off('change', broadcast);
        for (const client of wss.clients) client.terminate();
        wss.close(() => resolve());
      }),
  };
}
