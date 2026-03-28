import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { getRenderQueue } from '../../shared/queue.mjs';
import { getRedis } from '../../shared/redis.mjs';
import { PRESETS } from '../presets.mjs';

const app = new Hono();

/** POST /v1/render — Submit a render job. */
app.post('/', async (c) => {
  const body = await c.req.json();
  const { bundleId, compositionId, inputProps, options = {}, callbackUrl } = body;

  if (!compositionId) {
    return c.json({ error: 'compositionId is required' }, 400);
  }

  const renderId = nanoid(21);

  // Merge preset defaults with explicit options
  const preset = PRESETS[options.preset] || PRESETS.standard;
  const mergedOptions = { ...preset, ...options };
  delete mergedOptions.preset;

  const jobData = {
    renderId,
    bundleId: bundleId || 'default',
    compositionId,
    inputProps: inputProps || {},
    options: mergedOptions,
    callbackUrl,
  };

  // Store initial state in Redis
  const redis = getRedis();
  await redis.hset(`render:${renderId}`, {
    status: 'queued',
    jobData: JSON.stringify(jobData),
    createdAt: Date.now().toString(),
    updatedAt: Date.now().toString(),
  });

  // Add to BullMQ queue
  const queue = getRenderQueue();
  await queue.add('render', jobData, {
    jobId: renderId,
  });

  return c.json({ renderId, status: 'queued' }, 202);
});

/** GET /v1/render/:renderId — Query render status. */
app.get('/:renderId', async (c) => {
  const { renderId } = c.req.param();
  const redis = getRedis();
  const data = await redis.hgetall(`render:${renderId}`);

  if (!data || !data.status) {
    return c.json({ error: 'Render not found' }, 404);
  }

  const response = {
    renderId,
    status: data.status,
  };

  if (data.progress) {
    response.progress = JSON.parse(data.progress);
  }
  if (data.result) {
    response.result = JSON.parse(data.result);
  }
  if (data.error) {
    response.error = data.error;
  }

  return c.json(response);
});

export default app;
