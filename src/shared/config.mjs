import os from 'node:os';

export const config = {
  // Redis
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',

  // S3 / Tigris
  s3: {
    region: process.env.AWS_REGION || 'auto',
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    bucket: process.env.BUCKET_NAME || 'renderbase-storage',
  },

  // API
  port: parseInt(process.env.PORT || '3000', 10),
  apiKey: process.env.API_KEY || '',

  // Worker
  workerPort: parseInt(process.env.WORKER_PORT || '8080', 10),
  bundleCachePath: process.env.BUNDLE_CACHE_PATH || '/tmp/bundles',
  renderTmpPath: process.env.RENDER_TMP_PATH || '/tmp/renders',
  renderConcurrency: Math.max(1, Math.floor(os.cpus().length * 0.75)),

  // Queue
  queueName: 'render-queue',

  // Sentry
  sentryDsn: process.env.SENTRY_DSN || '',
  sentryEnvironment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
};
