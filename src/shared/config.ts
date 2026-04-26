import os from 'node:os';

export interface S3Config {
  region: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucket: string;
}

export type StorageBackend = 'local' | 's3';

export interface Config {
  redisUrl: string;
  storageBackend: StorageBackend;
  localStoragePath: string;
  s3: S3Config;
  port: number;
  apiKey: string;
  workerPort: number;
  bundleCachePath: string;
  renderTmpPath: string;
  renderConcurrency: number;
  queueName: string;
  sentryDsn: string;
  sentryEnvironment: string;
}

export const config: Config = {
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  storageBackend: process.env.STORAGE_BACKEND === 'local' ? 'local' : 's3',
  localStoragePath: process.env.LOCAL_STORAGE_PATH || '/tmp/renderbase-storage',

  s3: {
    region: process.env.AWS_REGION || 'auto',
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    bucket: process.env.BUCKET_NAME || 'renderbase-storage',
  },

  port: parseInt(process.env.PORT || '3000', 10),
  apiKey: process.env.API_KEY || '',

  workerPort: parseInt(process.env.WORKER_PORT || '8080', 10),
  bundleCachePath: process.env.BUNDLE_CACHE_PATH || '/tmp/bundles',
  renderTmpPath: process.env.RENDER_TMP_PATH || '/tmp/renders',
  renderConcurrency: Math.max(1, Math.floor(os.cpus().length * 0.75)),

  queueName: 'render-queue',

  sentryDsn: process.env.SENTRY_DSN || '',
  sentryEnvironment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
};
