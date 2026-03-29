import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import { createRedis } from '../shared/redis.js';

export function attachWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    const match = url.pathname.match(/^\/v1\/ws\/([a-zA-Z0-9_-]+)$/);

    if (!match) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const renderId = match[1];
      handleConnection(ws, renderId);
    });
  });

  return wss;
}

async function handleConnection(ws: WebSocket, renderId: string): Promise<void> {
  const sub = createRedis();
  const channel = `render:${renderId}:progress`;

  const onMessage = (_ch: string, message: string) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(message);
    }
  };

  await sub.subscribe(channel);
  sub.on('message', onMessage);

  ws.on('close', () => {
    sub.unsubscribe(channel);
    sub.disconnect();
  });

  ws.on('error', () => {
    sub.unsubscribe(channel);
    sub.disconnect();
  });
}
