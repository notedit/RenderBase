import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { extract } from 'tar';
import { getStorage, getMimeType } from '../../shared/storage.js';

interface BundleInfo {
  id: string;
  files: number;
  totalSize: number;
  lastModified?: Date;
}

const app = new Hono();

app.post('/', async (c) => {
  const contentType = c.req.header('content-type') || '';

  let bundleId: string;
  let tarBuffer: Buffer;

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    bundleId = (formData.get('bundleId') as string) || nanoid(12);
    const file = formData.get('bundle') as File | null;
    if (!file) {
      return c.json({ error: 'bundle file is required' }, 400);
    }
    tarBuffer = Buffer.from(await file.arrayBuffer());
  } else {
    bundleId = c.req.query('bundleId') || c.req.header('x-bundle-id') || nanoid(12);
    tarBuffer = Buffer.from(await c.req.arrayBuffer());
  }

  const tmpDir = path.join(os.tmpdir(), `bundle-upload-${bundleId}`);
  await fs.mkdir(tmpDir, { recursive: true });

  const tarPath = path.join(tmpDir, 'bundle.tar.gz');
  await fs.writeFile(tarPath, tarBuffer);

  const extractDir = path.join(tmpDir, 'extracted');
  await fs.mkdir(extractDir, { recursive: true });
  await extract({ file: tarPath, cwd: extractDir });

  const storage = getStorage();
  const files = await walkDir(extractDir);
  await Promise.all(files.map(async (filePath) => {
    const relativePath = path.relative(extractDir, filePath);
    const key = `bundles/${bundleId}/${relativePath}`;
    const content = await fs.readFile(filePath);
    const mime = getMimeType(filePath);
    await storage.uploadFile(key, content, mime);
  }));

  await fs.rm(tmpDir, { recursive: true, force: true });

  return c.json({
    bundleId,
    files: files.length,
    message: 'Bundle uploaded successfully',
  });
});

app.get('/', async (c) => {
  const objects = await getStorage().listObjects('bundles/');

  const bundleMap = new Map<string, BundleInfo>();
  for (const obj of objects) {
    const parts = obj.key.split('/');
    if (parts.length < 3) continue;
    const id = parts[1];
    if (!bundleMap.has(id)) {
      bundleMap.set(id, {
        id,
        files: 0,
        totalSize: 0,
        lastModified: obj.lastModified,
      });
    }
    const bundle = bundleMap.get(id)!;
    bundle.files++;
    bundle.totalSize += obj.size;
    if (obj.lastModified && obj.lastModified > (bundle.lastModified || new Date(0))) {
      bundle.lastModified = obj.lastModified;
    }
  }

  return c.json({
    bundles: Array.from(bundleMap.values()),
  });
});

async function walkDir(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walkDir(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

export default app;
