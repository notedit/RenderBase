import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { config } from '../shared/config.mjs';
import { Sentry } from '../shared/sentry.mjs';
import renderRoutes from './routes/render.mjs';
import bundleRoutes from './routes/bundles.mjs';
import downloadRoutes from './routes/download.mjs';

const app = new Hono();

// Middleware
app.use('*', logger());

// Optional API key authentication
if (config.apiKey) {
  app.use('/v1/*', async (c, next) => {
    const auth = c.req.header('Authorization');
    if (auth !== `Bearer ${config.apiKey}`) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });
}

// Health check
app.get('/health', (c) => {
  return c.json({ ok: true, service: 'renderbase-api' });
});

// Routes
app.route('/v1/render', renderRoutes);
app.route('/v1/bundles', bundleRoutes);
app.route('/v1/download', downloadRoutes);

// Global error handler
app.onError((err, c) => {
  Sentry.captureException(err, {
    extra: {
      method: c.req.method,
      path: c.req.path,
    },
  });
  console.error('[API Error]', err);
  return c.json({ error: err.message || 'Internal server error' }, 500);
});

export default app;
