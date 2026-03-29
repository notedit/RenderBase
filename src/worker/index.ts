import { initSentry, Sentry } from '../shared/sentry.js';
initSentry('renderbase-worker');

import http from 'node:http';
import os from 'node:os';
import { Worker as BullWorker, type Job } from 'bullmq';
import { createRedis, getRedis, getPublisher } from '../shared/redis.js';
import { config } from '../shared/config.js';
import { ensureBrowser, closeBrowser } from './browser.js';
import { render, type RenderTask } from './render.js';

const bullWorker = new BullWorker(
  config.queueName,
  async (job: Job<RenderTask>) => {
    return Sentry.startSpan(
      { name: 'render-job', op: 'render', attributes: { renderId: job.data.renderId, bundleId: job.data.bundleId } },
      async () => {
        console.log(`[RenderBase] Starting render: ${job.data.renderId}`);
        const result = await render(job.data);

        const redis = getRedis();
        const publisher = getPublisher();

        await redis.hset(`render:${job.data.renderId}`, {
          status: 'completed',
          result: JSON.stringify(result),
          updatedAt: Date.now().toString(),
        });

        publisher.publish(
          `render:${job.data.renderId}:progress`,
          JSON.stringify({
            type: 'completed',
            url: `/v1/download/${job.data.renderId}`,
            durationMs: result.durationMs,
          })
        );

        if (job.data.callbackUrl) {
          try {
            await fetch(job.data.callbackUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                status: 'completed',
                renderId: job.data.renderId,
                url: `/v1/download/${job.data.renderId}`,
                durationMs: result.durationMs,
              }),
            });
          } catch (err) {
            console.error(`[RenderBase] Webhook failed:`, (err as Error).message);
          }
        }

        console.log(`[RenderBase] Render complete: ${job.data.renderId} (${result.durationMs}ms)`);
        return result;
      }
    );
  },
  {
    connection: createRedis(),
    concurrency: 1,
    lockDuration: 300_000,
    stalledInterval: 60_000,
  }
);

bullWorker.on('failed', async (job, err) => {
  console.error(`[RenderBase] Job ${job?.id} failed:`, err.message);
  Sentry.captureException(err, {
    extra: { jobId: job?.id, renderId: job?.data?.renderId },
  });

  if (job) {
    const redis = getRedis();
    const publisher = getPublisher();

    await redis.hset(`render:${job.data.renderId}`, {
      status: 'failed',
      error: err.message,
      updatedAt: Date.now().toString(),
    });

    publisher.publish(
      `render:${job.data.renderId}:progress`,
      JSON.stringify({ type: 'failed', error: err.message })
    );

    if (job.data.callbackUrl) {
      try {
        await fetch(job.data.callbackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'failed',
            renderId: job.data.renderId,
            error: err.message,
          }),
        });
      } catch (cbErr) {
        console.error(`[RenderBase] Webhook failed:`, (cbErr as Error).message);
      }
    }
  }
});

const server = http.createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      service: 'renderbase-worker',
      cpus: os.cpus().length,
      memFree: Math.round(os.freemem() / 1024 / 1024) + 'MB',
    }));
    return;
  }
  res.writeHead(404);
  res.end();
});

await ensureBrowser();
server.listen(config.workerPort, () => {
  console.log(`[RenderBase] Worker ready on :${config.workerPort}`);
});

async function shutdown() {
  console.log('[RenderBase] Worker shutting down...');
  await bullWorker.close();
  await closeBrowser();
  await Sentry.flush(2000);
  server.close();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
