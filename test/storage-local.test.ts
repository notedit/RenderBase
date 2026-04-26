import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { LocalStorage } from '../src/shared/storage-local.js';

let root: string;
let storage: LocalStorage;

before(async () => {
  root = path.join(os.tmpdir(), `rb-storage-test-${randomBytes(6).toString('hex')}`);
  await fs.mkdir(root, { recursive: true });
  storage = new LocalStorage(root);
});

after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const entry of await fs.readdir(root)) {
    await fs.rm(path.join(root, entry), { recursive: true, force: true });
  }
});

describe('LocalStorage upload + read', () => {
  it('uploadFile writes content and exists returns true', async () => {
    await storage.uploadFile('a/b/file.txt', 'hello');
    assert.equal(await storage.exists('a/b/file.txt'), true);
    const onDisk = await fs.readFile(path.join(root, 'a/b/file.txt'), 'utf8');
    assert.equal(onDisk, 'hello');
  });

  it('exists returns false for missing key', async () => {
    assert.equal(await storage.exists('does/not/exist'), false);
  });

  it('openReadStream returns size and stream that yields content', async () => {
    await storage.uploadFile('video.mp4', Buffer.from('binarydata'));
    const { stream, size, contentType } = await storage.openReadStream('video.mp4');
    assert.equal(size, 10);
    assert.equal(contentType, 'video/mp4');
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    assert.equal(Buffer.concat(chunks).toString(), 'binarydata');
  });
});

describe('LocalStorage listObjects', () => {
  it('lists files under a prefix', async () => {
    await storage.uploadFile('bundles/a/index.html', '1');
    await storage.uploadFile('bundles/a/asset.js', '2');
    await storage.uploadFile('bundles/b/index.html', '3');
    await storage.uploadFile('renders/x/output.mp4', '4');

    const aOnly = await storage.listObjects('bundles/a');
    const keys = aOnly.map(o => o.key).sort();
    assert.deepEqual(keys, ['bundles/a/asset.js', 'bundles/a/index.html']);

    const allBundles = await storage.listObjects('bundles/');
    assert.equal(allBundles.length, 3);
  });

  it('returns empty array for missing prefix', async () => {
    const items = await storage.listObjects('nope/');
    assert.deepEqual(items, []);
  });

  it('skips lingering .tmp.* files', async () => {
    await storage.uploadFile('x/data.bin', 'real');
    await fs.writeFile(path.join(root, 'x/data.bin.tmp.deadbeef'), 'leftover');
    const items = await storage.listObjects('x/');
    const keys = items.map(o => o.key);
    assert.deepEqual(keys, ['x/data.bin']);
  });
});

describe('LocalStorage downloadDirectory', () => {
  it('copies entire prefix to destDir preserving tree', async () => {
    await storage.uploadFile('bundles/foo/index.html', 'idx');
    await storage.uploadFile('bundles/foo/sub/bundle.js', 'js');

    const dest = path.join(os.tmpdir(), `rb-dl-${randomBytes(6).toString('hex')}`);
    try {
      await storage.downloadDirectory('bundles/foo/', dest);
      assert.equal(await fs.readFile(path.join(dest, 'index.html'), 'utf8'), 'idx');
      assert.equal(await fs.readFile(path.join(dest, 'sub/bundle.js'), 'utf8'), 'js');
    } finally {
      await fs.rm(dest, { recursive: true, force: true });
    }
  });

  it('is a no-op when prefix does not exist', async () => {
    const dest = path.join(os.tmpdir(), `rb-dl-${randomBytes(6).toString('hex')}`);
    await storage.downloadDirectory('missing/', dest);
    // Should not throw; dest may or may not be created depending on implementation
    await fs.rm(dest, { recursive: true, force: true });
  });
});

describe('LocalStorage path safety', () => {
  it('rejects keys with .. segments', async () => {
    await assert.rejects(
      () => storage.uploadFile('../escape.txt', 'bad'),
      /Path traversal|Invalid storage key/,
    );
  });

  it('rejects absolute keys', async () => {
    await assert.rejects(
      () => storage.uploadFile('/abs.txt', 'bad'),
      /Invalid storage key/,
    );
  });

  it('rejects nested .. segments', async () => {
    await assert.rejects(
      () => storage.uploadFile('a/../../escape.txt', 'bad'),
      /Path traversal|Invalid storage key/,
    );
  });
});

describe('LocalStorage atomicity', () => {
  it('concurrent uploads to same key leave no .tmp residue', async () => {
    const writes = Array.from({ length: 8 }, (_, i) =>
      storage.uploadFile('concurrent.txt', `v${i}`)
    );
    await Promise.all(writes);
    const entries = await fs.readdir(root);
    const tmpResidue = entries.filter(e => e.includes('.tmp.'));
    assert.deepEqual(tmpResidue, []);
    const final = await fs.readFile(path.join(root, 'concurrent.txt'), 'utf8');
    assert.match(final, /^v[0-7]$/);
  });
});

describe('LocalStorage getPresignedUrl', () => {
  it('returns null (caller should fall back to streaming)', async () => {
    await storage.uploadFile('renders/x/out.mp4', 'data');
    const url = await storage.getPresignedUrl('renders/x/out.mp4');
    assert.equal(url, null);
  });
});
