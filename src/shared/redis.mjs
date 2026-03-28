import Redis from 'ioredis';
import { config } from './config.mjs';

/**
 * Create an ioredis instance from REDIS_URL.
 * BullMQ requires maxRetriesPerRequest: null.
 */
export function createRedis(options = {}) {
  return new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    ...options,
  });
}

/** Shared connection for general use (progress updates, state reads). */
let _shared;
export function getRedis() {
  if (!_shared) _shared = createRedis();
  return _shared;
}

/** Dedicated pub/sub publisher. */
let _pub;
export function getPublisher() {
  if (!_pub) _pub = createRedis();
  return _pub;
}
