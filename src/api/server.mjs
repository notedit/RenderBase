import { initSentry, Sentry } from '../shared/sentry.mjs';
initSentry('renderbase-api');

import { serve } from '@hono/node-server';
import { config } from '../shared/config.mjs';
import { attachWebSocket } from './ws.mjs';
import app from './app.mjs';

// Start server
const server = serve({
  fetch: app.fetch,
  port: config.port,
}, (info) => {
  console.log(`[RenderBase] API server running on :${info.port}`);
});

// Attach WebSocket handler
attachWebSocket(server);

// Graceful shutdown
async function shutdown() {
  console.log('[RenderBase] API shutting down...');
  await Sentry.flush(2000);
  server.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
