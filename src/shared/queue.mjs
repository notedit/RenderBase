import { Queue } from 'bullmq';
import { createRedis } from './redis.mjs';
import { config } from './config.mjs';

let _queue;

/** Get or create the shared BullMQ render queue. */
export function getRenderQueue() {
  if (!_queue) {
    _queue = new Queue(config.queueName, {
      connection: createRedis(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 200 },
      },
    });
  }
  return _queue;
}
