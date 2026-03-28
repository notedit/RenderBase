import { Redis, type RedisOptions } from 'ioredis';
import { config } from './config.js';

export function createRedis(options: Partial<RedisOptions> = {}): Redis {
  return new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    ...options,
  });
}

let _shared: Redis | null = null;
export function getRedis(): Redis {
  if (!_shared) _shared = createRedis();
  return _shared;
}

let _pub: Redis | null = null;
export function getPublisher(): Redis {
  if (!_pub) _pub = createRedis();
  return _pub;
}
