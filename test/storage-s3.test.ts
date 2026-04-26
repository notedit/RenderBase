import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';

// ─── Mock AWS SDK before importing S3Storage ───

const sentCommands: any[] = [];
const objects = new Map<string, { body: Buffer; contentType?: string; lastModified?: Date }>();
const listResponses: { contents: any[]; truncated?: boolean }[] = [];

mock.module('@aws-sdk/client-s3', {
  namedExports: {
    S3Client: class {
      async send(cmd: any) {
        sentCommands.push(cmd);
        if (cmd.__type === 'put') {
          objects.set(cmd.Key, {
            body: Buffer.isBuffer(cmd.Body) ? cmd.Body : Buffer.from(cmd.Body),
            contentType: cmd.ContentType,
            lastModified: new Date(),
          });
          return {};
        }
        if (cmd.__type === 'get') {
          const obj = objects.get(cmd.Key);
          if (!obj) {
            const err: any = new Error('NoSuchKey');
            err.name = 'NoSuchKey';
            throw err;
          }
          return {
            Body: {
              transformToByteArray: async () => obj.body,
              [Symbol.asyncIterator]: async function* () { yield obj.body; },
              on: () => {},
              read: () => null,
            },
            ContentLength: obj.body.length,
            ContentType: obj.contentType,
          };
        }
        if (cmd.__type === 'list') {
          if (listResponses.length > 0) {
            const r = listResponses.shift()!;
            return { Contents: r.contents, IsTruncated: r.truncated };
          }
          const items = Array.from(objects.entries())
            .filter(([k]) => k.startsWith(cmd.Prefix ?? ''))
            .map(([k, v]) => ({ Key: k, Size: v.body.length, LastModified: v.lastModified }));
          return { Contents: items, IsTruncated: false };
        }
        return {};
      }
    },
    PutObjectCommand: class { constructor(p: any) { Object.assign(this, p, { __type: 'put' }); } },
    GetObjectCommand: class { constructor(p: any) { Object.assign(this, p, { __type: 'get' }); } },
    ListObjectsV2Command: class { constructor(p: any) { Object.assign(this, p, { __type: 'list' }); } },
  },
});

mock.module('@aws-sdk/s3-request-presigner', {
  namedExports: {
    getSignedUrl: async (_client: any, cmd: any, opts: any) =>
      `https://signed.example.com/${cmd.Key}?expires=${opts?.expiresIn ?? 'default'}`,
  },
});

const { S3Storage } = await import('../src/shared/storage-s3.js');

beforeEach(() => {
  sentCommands.length = 0;
  objects.clear();
  listResponses.length = 0;
});

describe('S3Storage upload + read', () => {
  it('uploadFile sends PutObjectCommand with correct args', async () => {
    const s = new S3Storage();
    await s.uploadFile('a/b.txt', Buffer.from('hi'), 'text/plain');
    const put = sentCommands.find((c: any) => c.__type === 'put');
    assert.ok(put);
    assert.equal(put.Key, 'a/b.txt');
    assert.equal(put.ContentType, 'text/plain');
    assert.equal(put.Body.toString(), 'hi');
  });

  it('exists returns true for present key, false for missing', async () => {
    const s = new S3Storage();
    await s.uploadFile('present', 'x');
    assert.equal(await s.exists('present'), true);
    assert.equal(await s.exists('missing'), false);
  });

  it('openReadStream returns size + contentType', async () => {
    const s = new S3Storage();
    await s.uploadFile('vid.mp4', Buffer.from('1234567890'), 'video/mp4');
    const { size, contentType } = await s.openReadStream('vid.mp4');
    assert.equal(size, 10);
    assert.equal(contentType, 'video/mp4');
  });

  it('downloadFile writes content to local path', async () => {
    const s = new S3Storage();
    await s.uploadFile('k', Buffer.from('payload'));
    const dest = path.join(os.tmpdir(), `rb-s3-dl-${randomBytes(6).toString('hex')}.bin`);
    try {
      await s.downloadFile('k', dest);
      const got = await fs.readFile(dest);
      assert.equal(got.toString(), 'payload');
    } finally {
      await fs.rm(dest, { force: true });
    }
  });
});

describe('S3Storage listObjects pagination', () => {
  it('follows continuation tokens', async () => {
    listResponses.push(
      { contents: [{ Key: 'p/1', Size: 1, LastModified: new Date() }], truncated: true },
      { contents: [{ Key: 'p/2', Size: 2, LastModified: new Date() }], truncated: false },
    );
    // Need NextContinuationToken in first response
    listResponses[0] = { ...listResponses[0], contents: listResponses[0].contents } as any;

    const s = new S3Storage();
    // Patch to ensure continuation: redo with token
    const fakeClient = (s as any).client;
    const origSend = fakeClient.send.bind(fakeClient);
    let call = 0;
    fakeClient.send = async (cmd: any) => {
      const res = await origSend(cmd);
      if (cmd.__type === 'list' && call === 0 && res.IsTruncated) {
        res.NextContinuationToken = 'tok';
      }
      call++;
      return res;
    };

    const items = await s.listObjects('p/');
    assert.equal(items.length, 2);
    assert.deepEqual(items.map(i => i.key).sort(), ['p/1', 'p/2']);
  });
});

describe('S3Storage downloadDirectory', () => {
  it('downloads all keys under a prefix', async () => {
    const s = new S3Storage();
    await s.uploadFile('bundles/x/index.html', 'idx');
    await s.uploadFile('bundles/x/sub/a.js', 'js');

    const dest = path.join(os.tmpdir(), `rb-s3-dir-${randomBytes(6).toString('hex')}`);
    try {
      await s.downloadDirectory('bundles/x/', dest);
      assert.equal(await fs.readFile(path.join(dest, 'index.html'), 'utf8'), 'idx');
      assert.equal(await fs.readFile(path.join(dest, 'sub/a.js'), 'utf8'), 'js');
    } finally {
      await fs.rm(dest, { recursive: true, force: true });
    }
  });
});

describe('S3Storage getPresignedUrl', () => {
  it('returns presigned URL with expiry', async () => {
    const s = new S3Storage();
    const url = await s.getPresignedUrl('renders/abc/out.mp4', 1800);
    assert.equal(url, 'https://signed.example.com/renders/abc/out.mp4?expires=1800');
  });

  it('uses default 3600 when expiresIn omitted', async () => {
    const s = new S3Storage();
    const url = await s.getPresignedUrl('k');
    assert.match(url!, /expires=3600/);
  });
});
