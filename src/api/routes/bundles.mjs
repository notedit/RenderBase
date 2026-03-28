import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { extract } from 'tar';
import { uploadFile, listObjects, getObject } from '../../shared/s3.mjs';

const app = new Hono();

/** POST /v1/bundles — Upload a Remotion bundle (.tar.gz). */
app.post('/', async (c) => {
  const contentType = c.req.header('content-type') || '';

  let bundleId;
  let tarBuffer;

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    bundleId = formData.get('bundleId') || nanoid(12);
    const file = formData.get('bundle');
    if (!file) {
      return c.json({ error: 'bundle file is required' }, 400);
    }
    tarBuffer = Buffer.from(await file.arrayBuffer());
  } else {
    // Accept raw tar.gz body with bundleId in query/header
    bundleId = c.req.query('bundleId') || c.req.header('x-bundle-id') || nanoid(12);
    tarBuffer = Buffer.from(await c.req.arrayBuffer());
  }

  // Extract to a temp directory
  const tmpDir = path.join(os.tmpdir(), `bundle-upload-${bundleId}`);
  await fs.mkdir(tmpDir, { recursive: true });

  const tarPath = path.join(tmpDir, 'bundle.tar.gz');
  await fs.writeFile(tarPath, tarBuffer);

  const extractDir = path.join(tmpDir, 'extracted');
  await fs.mkdir(extractDir, { recursive: true });
  await extract({ file: tarPath, cwd: extractDir });

  // Upload all extracted files to S3
  const files = await walkDir(extractDir);
  await Promise.all(files.map(async (filePath) => {
    const relativePath = path.relative(extractDir, filePath);
    const key = `bundles/${bundleId}/${relativePath}`;
    const content = await fs.readFile(filePath);
    const mime = getMimeType(filePath);
    await uploadFile(key, content, mime);
  }));

  // Cleanup temp directory
  await fs.rm(tmpDir, { recursive: true, force: true });

  return c.json({
    bundleId,
    files: files.length,
    message: 'Bundle uploaded successfully',
  });
});

/** GET /v1/bundles — List available bundles. */
app.get('/', async (c) => {
  const objects = await listObjects('bundles/');

  // Group by bundle ID (first path segment after bundles/)
  const bundleMap = new Map();
  for (const obj of objects) {
    const parts = obj.Key.split('/');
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
    const bundle = bundleMap.get(id);
    bundle.files++;
    bundle.totalSize += obj.Size || 0;
    if (obj.LastModified > bundle.lastModified) {
      bundle.lastModified = obj.LastModified;
    }
  }

  return c.json({
    bundles: Array.from(bundleMap.values()),
  });
});

/** Recursively list all files in a directory. */
async function walkDir(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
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

/** Simple MIME type detection. */
function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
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
