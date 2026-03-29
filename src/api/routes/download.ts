import { Hono } from 'hono';
import { getRedis } from '../../shared/redis.js';
import { getPresignedUrl } from '../../shared/s3.js';

const app = new Hono();

app.get('/:renderId', async (c) => {
  const { renderId } = c.req.param();
  const redis = getRedis();
  const status = await redis.hget(`render:${renderId}`, 'status');

  if (!status) {
    return c.json({ error: 'Render not found' }, 404);
  }
  if (status !== 'completed') {
    return c.json({ error: 'Render not completed yet', status }, 409);
  }

  const resultStr = await redis.hget(`render:${renderId}`, 'result');
  const result = resultStr ? JSON.parse(resultStr) : {};
  const codec = result.codec || 'h264';
  const ext = codec === 'vp8' || codec === 'vp9' ? 'webm' : 'mp4';

  const key = `renders/${renderId}/output.${ext}`;
  const url = await getPresignedUrl(key, 3600);

  return c.redirect(url, 302);
});

export default app;
