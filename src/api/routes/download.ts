import { Hono } from 'hono';
import { Readable } from 'node:stream';
import { getRedis } from '../../shared/redis.js';
import { getStorage } from '../../shared/storage.js';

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
  const storage = getStorage();

  const url = await storage.getPresignedUrl(key, 3600);
  if (url) {
    return c.redirect(url, 302);
  }

  const { stream, size, contentType } = await storage.openReadStream(key);
  c.header('Content-Type', contentType ?? (ext === 'webm' ? 'video/webm' : 'video/mp4'));
  c.header('Content-Length', String(size));
  return c.body(Readable.toWeb(stream) as ReadableStream);
});

export default app;
