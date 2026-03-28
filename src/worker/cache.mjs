import fs from 'node:fs/promises';
import path from 'node:path';
import { downloadDirectory } from '../shared/s3.mjs';
import { config } from '../shared/config.mjs';

/**
 * Get local path for a bundle, downloading from Tigris if not cached.
 * On Fly.io suspend, /tmp survives → cache hit → zero download latency.
 */
export async function getBundlePath(bundleId) {
  const localPath = path.join(config.bundleCachePath, bundleId);

  try {
    await fs.access(path.join(localPath, 'index.html'));
    return localPath; // Cache hit
  } catch {
    // Download from Tigris
    console.log(`[RenderBase] Downloading bundle: ${bundleId}`);
    await fs.mkdir(localPath, { recursive: true });
    await downloadDirectory(`bundles/${bundleId}/`, localPath);
    console.log(`[RenderBase] Bundle cached: ${bundleId}`);
    return localPath;
  }
}
