import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { config } from '../shared/config.js';
import { Sentry } from '../shared/sentry.js';
import renderRoutes from './routes/render.js';
import bundleRoutes from './routes/bundles.js';
import downloadRoutes from './routes/download.js';

const app = new Hono();

app.use('*', logger());

if (config.apiKey) {
  app.use('/v1/*', async (c, next) => {
    const auth = c.req.header('Authorization');
    if (auth !== `Bearer ${config.apiKey}`) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    await next();
  });
}

app.get('/health', (c) => {
  return c.json({ ok: true, service: 'renderbase-api' });
});

app.route('/v1/render', renderRoutes);
app.route('/v1/bundles', bundleRoutes);
app.route('/v1/download', downloadRoutes);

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
