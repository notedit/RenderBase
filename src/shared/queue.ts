import { Queue } from 'bullmq';
import { createRedis } from './redis.js';
import { config } from './config.js';

let _queue: Queue | null = null;

export function getRenderQueue(): Queue {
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
