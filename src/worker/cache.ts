import fs from 'node:fs/promises';
import path from 'node:path';
import { getStorage } from '../shared/storage.js';
import { config } from '../shared/config.js';

export async function getBundlePath(bundleId: string): Promise<string> {
  const localPath = path.join(config.bundleCachePath, bundleId);

  try {
    await fs.access(path.join(localPath, 'index.html'));
    return localPath;
  } catch {
    console.log(`[RenderBase] Downloading bundle: ${bundleId}`);
    await fs.mkdir(localPath, { recursive: true });
    await getStorage().downloadDirectory(`bundles/${bundleId}/`, localPath);
    console.log(`[RenderBase] Bundle cached: ${bundleId}`);
    return localPath;
  }
}
