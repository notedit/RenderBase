import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/shared/config.mjs';

describe('Config', () => {
  it('has default Redis URL', () => {
    assert.ok(config.redisUrl);
    assert.match(config.redisUrl, /redis:\/\//);
  });

  it('has default S3 bucket', () => {
    assert.equal(config.s3.bucket, 'renderbase-storage');
  });

  it('has default API port', () => {
    assert.equal(typeof config.port, 'number');
    assert.ok(config.port > 0);
  });

  it('has default worker port', () => {
    assert.equal(typeof config.workerPort, 'number');
    assert.ok(config.workerPort > 0);
  });

  it('computes render concurrency from CPUs', () => {
    assert.equal(typeof config.renderConcurrency, 'number');
    assert.ok(config.renderConcurrency >= 1);
  });

  it('has queue name', () => {
    assert.equal(config.queueName, 'render-queue');
  });

  it('has Sentry config fields', () => {
    assert.equal(typeof config.sentryDsn, 'string');
    assert.equal(typeof config.sentryEnvironment, 'string');
  });
});
