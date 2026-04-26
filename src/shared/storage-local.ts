import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Storage, StorageObject, ReadStreamResult } from './storage.js';
import { getMimeType } from './storage.js';

export class LocalStorage implements Storage {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    if (!key || key.startsWith('/') || key.startsWith('\\')) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    const normalized = path.posix.normalize(key);
    if (normalized.startsWith('..') || normalized.split('/').includes('..')) {
      throw new Error(`Path traversal in storage key: ${key}`);
    }
    return path.join(this.root, normalized);
  }

  async uploadFile(key: string, body: Buffer | string, _contentType?: string): Promise<void> {
    const target = this.resolve(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp.${randomBytes(8).toString('hex')}`;
    try {
      await fs.writeFile(tmp, body);
      await fs.rename(tmp, target);
    } catch (err) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
  }

  async downloadFile(key: string, destPath: string): Promise<void> {
    const src = this.resolve(key);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.copyFile(src, destPath);
  }

  async downloadDirectory(prefix: string, destDir: string): Promise<void> {
    const src = this.resolve(prefix.replace(/\/$/, ''));
    try {
      const stat = await fs.stat(src);
      if (!stat.isDirectory()) return;
    } catch {
      return;
    }
    await fs.mkdir(destDir, { recursive: true });
    await fs.cp(src, destDir, { recursive: true });
  }

  async listObjects(prefix: string): Promise<StorageObject[]> {
    const trimmed = prefix.replace(/\/$/, '');
    const base = trimmed === '' ? this.root : this.resolve(trimmed);
    let entries: string[];
    try {
      entries = await fs.readdir(base, { recursive: true }) as string[];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }

    const items: StorageObject[] = [];
    for (const rel of entries) {
      const full = path.join(base, rel);
      const stat = await fs.stat(full);
      if (!stat.isFile()) continue;
      if (rel.includes('.tmp.')) continue;
      const relPosix = rel.split(path.sep).join('/');
      const key = trimmed === '' ? relPosix : `${trimmed}/${relPosix}`;
      items.push({ key, size: stat.size, lastModified: stat.mtime });
    }
    return items;
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  async getPresignedUrl(_key: string, _expiresIn?: number): Promise<string | null> {
    return null;
  }

  async openReadStream(key: string): Promise<ReadStreamResult> {
    const target = this.resolve(key);
    const stat = await fs.stat(target);
    return {
      stream: createReadStream(target),
      size: stat.size,
      contentType: getMimeType(target),
    };
  }
}
