import { WebSocketServer } from 'ws';
import { createRedis } from '../shared/redis.mjs';

/**
 * Attach WebSocket upgrade handling to an HTTP server.
 * Clients connect to /v1/ws/:renderId to receive real-time progress.
 */
export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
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

async function handleConnection(ws, renderId) {
  const sub = createRedis();
  const channel = `render:${renderId}:progress`;

  const onMessage = (_ch, message) => {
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
