import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { getRenderQueue } from '../../shared/queue.js';
import { getRedis } from '../../shared/redis.js';
import { PRESETS } from '../presets.js';

export interface RenderOptions {
  preset?: string;
  codec?: string;
  audioCodec?: string;
  imageFormat?: string;
  jpegQuality?: number;
  width?: number;
  height?: number;
  fps?: number;
  x264Preset?: string;
  videoBitrate?: string | null;
  audioBitrate?: string | null;
  scale?: number;
  concurrency?: number;
  timeoutMs?: number;
}

export interface RenderRequest {
  bundleId?: string;
  compositionId: string;
  inputProps?: Record<string, unknown>;
  options?: RenderOptions;
  callbackUrl?: string;
}

const app = new Hono();

app.post('/', async (c) => {
  const body: RenderRequest = await c.req.json();
  const { bundleId, compositionId, inputProps, options = {}, callbackUrl } = body;

  if (!compositionId) {
    return c.json({ error: 'compositionId is required' }, 400);
  }

  const renderId = nanoid(21);

  const preset = PRESETS[options.preset || ''] || PRESETS.standard;
  const mergedOptions: Record<string, unknown> = { ...preset, ...options };
  delete mergedOptions.preset;

  const jobData = {
    renderId,
    bundleId: bundleId || 'default',
    compositionId,
    inputProps: inputProps || {},
    options: mergedOptions,
    callbackUrl,
  };

  const redis = getRedis();
  await redis.hset(`render:${renderId}`, {
    status: 'queued',
    jobData: JSON.stringify(jobData),
    createdAt: Date.now().toString(),
    updatedAt: Date.now().toString(),
  });

  const queue = getRenderQueue();
  await queue.add('render', jobData, {
    jobId: renderId,
  });

  return c.json({ renderId, status: 'queued' }, 202);
});

app.get('/:renderId', async (c) => {
  const { renderId } = c.req.param();
  const redis = getRedis();
  const data = await redis.hgetall(`render:${renderId}`);

  if (!data || !data.status) {
    return c.json({ error: 'Render not found' }, 404);
  }

  const response: Record<string, unknown> = {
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
