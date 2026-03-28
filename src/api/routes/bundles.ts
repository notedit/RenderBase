import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { extract } from 'tar';
import { uploadFile, listObjects } from '../../shared/s3.js';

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

  const files = await walkDir(extractDir);
  await Promise.all(files.map(async (filePath) => {
    const relativePath = path.relative(extractDir, filePath);
    const key = `bundles/${bundleId}/${relativePath}`;
    const content = await fs.readFile(filePath);
    const mime = getMimeType(filePath);
    await uploadFile(key, content, mime);
  }));

  await fs.rm(tmpDir, { recursive: true, force: true });

  return c.json({
    bundleId,
    files: files.length,
    message: 'Bundle uploaded successfully',
  });
});

app.get('/', async (c) => {
  const objects = await listObjects('bundles/');

  const bundleMap = new Map<string, BundleInfo>();
  for (const obj of objects) {
    const parts = obj.Key!.split('/');
    if (parts.length < 3) continue;
    const id = parts[1];
    if (!bundleMap.has(id)) {
      bundleMap.set(id, {
        id,
        files: 0,
        totalSize: 0,
        lastModified: obj.LastModified,
      });
    }
    const bundle = bundleMap.get(id)!;
    bundle.files++;
    bundle.totalSize += obj.Size || 0;
    if (obj.LastModified && obj.LastModified > (bundle.lastModified || new Date(0))) {
      bundle.lastModified = obj.LastModified;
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

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.mjs': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.wav': 'audio/wav',
  };
  return types[ext] || 'application/octet-stream';
}

export default app;
