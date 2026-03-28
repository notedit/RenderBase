import { initSentry, Sentry } from '../shared/sentry.js';
initSentry('renderbase-api');

import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { config } from '../shared/config.js';
import { attachWebSocket } from './ws.js';
import app from './app.js';

const server = serve({
  fetch: app.fetch,
  port: config.port,
}, (info) => {
  console.log(`[RenderBase] API server running on :${info.port}`);
}) as unknown as Server;

attachWebSocket(server);

async function shutdown() {
  console.log('[RenderBase] API shutting down...');
  await Sentry.flush(2000);
  server.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
