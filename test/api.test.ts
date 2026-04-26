import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// ─── Mock external dependencies before importing app ───

const redisData = new Map<string, Record<string, string>>();
const mockRedisInstance = {
  hset: mock.fn(async (key: string, obj: Record<string, string>) => {
    const existing = redisData.get(key) || {};
    Object.assign(existing, obj);
    redisData.set(key, existing);
  }),
  hget: mock.fn(async (key: string, field: string) => {
    const data = redisData.get(key);
    return data ? data[field] : null;
  }),
  hgetall: mock.fn(async (key: string) => {
    return redisData.get(key) || {};
  }),
  subscribe: mock.fn(),
  on: mock.fn(),
  unsubscribe: mock.fn(),
  disconnect: mock.fn(),
};
mock.module('ioredis', {
  namedExports: {
    Redis: class MockRedis {
      constructor() { return mockRedisInstance as any; }
    },
  },
});

const addedJobs: Array<{ name: string; data: any; opts: any }> = [];
mock.module('bullmq', {
  namedExports: {
    Queue: class MockQueue {
      constructor() {}
      add(name: string, data: any, opts: any) {
        addedJobs.push({ name, data, opts });
        return Promise.resolve({ id: opts?.jobId || 'mock-job-id' });
      }
    },
    Worker: class MockWorker {
      constructor() {}
      on() {}
      close() { return Promise.resolve(); }
    },
  },
});

const fakeStorage = {
  uploadFile: mock.fn(async () => {}),
  downloadFile: mock.fn(async () => {}),
  downloadDirectory: mock.fn(async () => {}),
  listObjects: mock.fn(async () => []),
  exists: mock.fn(async () => true),
  getPresignedUrl: mock.fn(async () => 'https://mock-presigned-url.example.com/video.mp4'),
  openReadStream: mock.fn(async () => ({
    stream: null as any,
    size: 0,
    contentType: 'video/mp4',
  })),
};
mock.module('../src/shared/storage.js', {
  namedExports: {
    getStorage: () => fakeStorage,
    getMimeType: (p: string) => (p.endsWith('.html') ? 'text/html' : 'application/octet-stream'),
  },
});

mock.module('@sentry/node', {
  namedExports: {
    init: mock.fn(),
    captureException: mock.fn(),
    startSpan: mock.fn((_opts: any, fn: () => any) => fn()),
    flush: mock.fn(async () => {}),
    httpIntegration: mock.fn(() => ({})),
  },
});

const { default: app } = await import('../src/api/app.js');

// ─── Tests ───

describe('Health Check', () => {
  it('GET /health returns ok', async () => {
    const res = await app.request('/health');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, 'renderbase-api');
  });
});

describe('POST /v1/render', () => {
  beforeEach(() => {
    redisData.clear();
    addedJobs.length = 0;
  });

  it('returns 400 when compositionId is missing', async () => {
    const res = await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundleId: 'test' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'compositionId is required');
  });

  it('returns 202 with renderId on valid request', async () => {
    const res = await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: 'MyVideo',
        bundleId: 'test-bundle',
        inputProps: { title: 'Hello' },
      }),
    });
    assert.equal(res.status, 202);
    const body = await res.json();
    assert.ok(body.renderId);
    assert.equal(body.status, 'queued');
  });

  it('stores render state in Redis', async () => {
    const res = await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: 'MyVideo',
        inputProps: {},
      }),
    });
    const body = await res.json();
    const stored = redisData.get(`render:${body.renderId}`);
    assert.equal(stored!.status, 'queued');
    assert.ok(stored!.createdAt);
  });

  it('adds a job to BullMQ queue', async () => {
    const res = await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: 'MyVideo',
        bundleId: 'my-bundle',
        inputProps: { text: 'test' },
      }),
    });
    const body = await res.json();
    assert.equal(addedJobs.length, 1);
    assert.equal(addedJobs[0].name, 'render');
    assert.equal(addedJobs[0].data.renderId, body.renderId);
    assert.equal(addedJobs[0].data.bundleId, 'my-bundle');
    assert.equal(addedJobs[0].data.compositionId, 'MyVideo');
    assert.deepEqual(addedJobs[0].data.inputProps, { text: 'test' });
  });

  it('defaults bundleId to "default" when not provided', async () => {
    await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ compositionId: 'MyVideo' }),
    });
    assert.equal(addedJobs[0].data.bundleId, 'default');
  });

  it('merges preset options with explicit options', async () => {
    await app.request('/v1/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        compositionId: 'MyVideo',
        options: { preset: 'preview', jpegQuality: 70 },
      }),
    });
    const jobOpts = addedJobs[0].data.options;
    assert.equal(jobOpts.x264Preset, 'ultrafast');
    assert.equal(jobOpts.jpegQuality, 70);
    assert.equal(jobOpts.scale, 0.5);
    assert.equal(jobOpts.preset, undefined);
  });
});

describe('GET /v1/render/:renderId', () => {
  beforeEach(() => {
    redisData.clear();
  });

  it('returns 404 for non-existent render', async () => {
    const res = await app.request('/v1/render/nonexistent');
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, 'Render not found');
  });

  it('returns queued status', async () => {
    redisData.set('render:test-123', {
      status: 'queued',
      createdAt: Date.now().toString(),
    });
    const res = await app.request('/v1/render/test-123');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.renderId, 'test-123');
    assert.equal(body.status, 'queued');
  });

  it('returns rendering status with progress', async () => {
    const progress = { renderedFrames: 150, totalFrames: 300, percent: 50 };
    redisData.set('render:test-456', {
      status: 'rendering',
      progress: JSON.stringify(progress),
    });
    const res = await app.request('/v1/render/test-456');
    const body = await res.json();
    assert.equal(body.status, 'rendering');
    assert.deepEqual(body.progress, progress);
  });

  it('returns completed status with result', async () => {
    const result = { durationMs: 12000, frames: 300, width: 1920, height: 1080 };
    redisData.set('render:test-789', {
      status: 'completed',
      result: JSON.stringify(result),
    });
    const res = await app.request('/v1/render/test-789');
    const body = await res.json();
    assert.equal(body.status, 'completed');
    assert.deepEqual(body.result, result);
  });

  it('returns failed status with error', async () => {
    redisData.set('render:test-fail', {
      status: 'failed',
      error: 'Chrome crashed',
    });
    const res = await app.request('/v1/render/test-fail');
    const body = await res.json();
    assert.equal(body.status, 'failed');
    assert.equal(body.error, 'Chrome crashed');
  });
});

describe('GET /v1/download/:renderId', () => {
  beforeEach(() => {
    redisData.clear();
  });

  it('returns 404 for non-existent render', async () => {
    const res = await app.request('/v1/download/nonexistent');
    assert.equal(res.status, 404);
  });

  it('returns 409 when render is not completed', async () => {
    redisData.set('render:pending-1', { status: 'rendering' });
    const res = await app.request('/v1/download/pending-1');
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.error, 'Render not completed yet');
  });

  it('returns 302 redirect for completed render', async () => {
    redisData.set('render:done-1', {
      status: 'completed',
      result: JSON.stringify({ codec: 'h264' }),
    });
    const res = await app.request('/v1/download/done-1', { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.ok(res.headers.get('location'));
  });
});

describe('GET /v1/bundles', () => {
  it('returns bundle list', async () => {
    const res = await app.request('/v1/bundles');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.bundles));
  });
});
