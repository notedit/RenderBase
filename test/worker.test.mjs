import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';

// ─── Mock external dependencies ───

const redisData = new Map();
const publishedMessages = [];
const mockRedisInstance = {
  hset: mock.fn(async (key, obj) => {
    const existing = redisData.get(key) || {};
    Object.assign(existing, obj);
    redisData.set(key, existing);
  }),
  hget: mock.fn(async (key, field) => {
    const data = redisData.get(key);
    return data ? data[field] : null;
  }),
  hgetall: mock.fn(async (key) => redisData.get(key) || {}),
  publish: mock.fn(async (channel, message) => {
    publishedMessages.push({ channel, message });
  }),
  subscribe: mock.fn(),
  on: mock.fn(),
  unsubscribe: mock.fn(),
  disconnect: mock.fn(),
};
mock.module('ioredis', {
  defaultExport: class MockRedis {
    constructor() { return mockRedisInstance; }
  },
});

mock.module('bullmq', {
  namedExports: {
    Queue: class MockQueue { constructor() {} add() { return Promise.resolve({}); } },
    Worker: class MockWorker { constructor() {} on() {} close() { return Promise.resolve(); } },
  },
});

// Mock S3 with file tracking
const uploadedFiles = [];
mock.module('@aws-sdk/client-s3', {
  namedExports: {
    S3Client: class MockS3Client {
      send(cmd) {
        if (cmd._key) {
          uploadedFiles.push(cmd._key);
        }
        return Promise.resolve({
          Contents: [],
          Body: { transformToByteArray: async () => Buffer.from('<html></html>') },
        });
      }
    },
    PutObjectCommand: class { constructor(p) { this._key = p.Key; } },
    GetObjectCommand: class {},
    ListObjectsV2Command: class {},
  },
});

mock.module('@aws-sdk/s3-request-presigner', {
  namedExports: {
    getSignedUrl: mock.fn(async () => 'https://mock-url.example.com'),
  },
});

// Mock Sentry
mock.module('@sentry/node', {
  namedExports: {
    init: mock.fn(),
    captureException: mock.fn(),
    startSpan: mock.fn((opts, fn) => fn()),
    flush: mock.fn(async () => {}),
    httpIntegration: mock.fn(() => ({})),
  },
});

// Mock Remotion renderer
const mockRenderResult = {
  slowestFrames: [
    { frame: 10, time: 200 },
    { frame: 20, time: 180 },
  ],
};
mock.module('@remotion/renderer', {
  namedExports: {
    openBrowser: mock.fn(async () => ({
      close: mock.fn(async () => {}),
    })),
    selectComposition: mock.fn(async (opts) => ({
      id: opts.id,
      width: 1920,
      height: 1080,
      fps: 30,
      durationInFrames: 300,
    })),
    renderMedia: mock.fn(async (opts) => {
      // Simulate writing an output file
      await fs.mkdir(path.dirname(opts.outputLocation), { recursive: true });
      await fs.writeFile(opts.outputLocation, Buffer.alloc(1024));

      // Simulate progress callbacks
      if (opts.onProgress) {
        opts.onProgress({ renderedFrames: 150, stitchStage: 'encoding' });
        opts.onProgress({ renderedFrames: 300, stitchStage: 'muxing' });
      }

      return mockRenderResult;
    }),
  },
});

// ─── Import modules under test ───
const { render } = await import('../src/worker/render.mjs');
const { getBundlePath } = await import('../src/worker/cache.mjs');
const { ensureBrowser, closeBrowser } = await import('../src/worker/browser.mjs');

// ─── Tests ───

describe('Browser Management', () => {
  it('ensureBrowser returns a browser instance', async () => {
    const browser = await ensureBrowser();
    assert.ok(browser);
  });

  it('ensureBrowser returns same instance on subsequent calls', async () => {
    const b1 = await ensureBrowser();
    const b2 = await ensureBrowser();
    assert.strictEqual(b1, b2);
  });

  it('closeBrowser cleans up', async () => {
    await closeBrowser();
    // After closing, next ensureBrowser should create a new one
    const browser = await ensureBrowser();
    assert.ok(browser);
  });
});

describe('Bundle Cache', () => {
  it('getBundlePath downloads bundle on cache miss', async () => {
    // getBundlePath will try fs.access which will fail (cache miss),
    // then call downloadDirectory (mocked via S3)
    // Since our mock S3 returns empty Contents, the dir will be created but empty
    // The function will still return the path
    const bundlePath = await getBundlePath('test-bundle-cache');
    assert.ok(bundlePath.includes('test-bundle-cache'));
  });
});

describe('Render Pipeline', () => {
  beforeEach(() => {
    redisData.clear();
    publishedMessages.length = 0;
    uploadedFiles.length = 0;
  });

  it('render completes and returns metadata', async () => {
    const task = {
      renderId: 'render-test-001',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: { title: 'Test' },
      options: {},
    };

    const metadata = await render(task);

    assert.equal(metadata.renderId, 'render-test-001');
    assert.equal(metadata.bundleId, 'test-bundle-cache');
    assert.equal(metadata.compositionId, 'TestComp');
    assert.equal(metadata.width, 1920);
    assert.equal(metadata.height, 1080);
    assert.equal(metadata.fps, 30);
    assert.equal(metadata.frames, 300);
    assert.equal(metadata.codec, 'h264');
    assert.ok(metadata.durationMs >= 0);
    assert.ok(metadata.completedAt);
  });

  it('render updates Redis status to rendering', async () => {
    const task = {
      renderId: 'render-test-002',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: {},
      options: {},
    };

    await render(task);

    // Check that hset was called with rendering status
    const calls = mockRedisInstance.hset.mock.calls;
    const renderingCall = calls.find(
      c => c.arguments[0] === 'render:render-test-002' && c.arguments[1].status === 'rendering'
    );
    assert.ok(renderingCall, 'should have set status to rendering');
  });

  it('render publishes progress to Redis pub/sub', async () => {
    const task = {
      renderId: 'render-test-003',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: {},
      options: {},
    };

    await render(task);

    const progressMessages = publishedMessages.filter(
      m => m.channel === 'render:render-test-003:progress'
    );
    assert.ok(progressMessages.length > 0, 'should publish progress messages');

    const parsed = JSON.parse(progressMessages[0].message);
    assert.equal(parsed.type, 'progress');
    assert.ok('renderedFrames' in parsed);
    assert.ok('totalFrames' in parsed);
    assert.ok('percent' in parsed);
  });

  it('render respects codec option for output extension', async () => {
    const task = {
      renderId: 'render-test-vp9',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: {},
      options: { codec: 'vp9' },
    };

    const metadata = await render(task);
    assert.equal(metadata.codec, 'vp9');
  });

  it('render applies dimension overrides', async () => {
    const { selectComposition } = await import('@remotion/renderer');

    const task = {
      renderId: 'render-test-dims',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: {},
      options: { width: 1280, height: 720, fps: 60 },
    };

    const metadata = await render(task);
    // The overrides are applied to composition, which is reflected in metadata
    assert.equal(metadata.width, 1280);
    assert.equal(metadata.height, 720);
    assert.equal(metadata.fps, 60);
  });

  it('render cleans up temp directory', async () => {
    const task = {
      renderId: 'render-test-cleanup',
      bundleId: 'test-bundle-cache',
      compositionId: 'TestComp',
      inputProps: {},
      options: {},
    };

    await render(task);

    const tmpDir = path.join(os.tmpdir(), 'renders', 'render-test-cleanup');
    try {
      await fs.access(tmpDir);
      assert.fail('temp directory should have been cleaned up');
    } catch {
      // Expected - directory should not exist
    }
  });
});
