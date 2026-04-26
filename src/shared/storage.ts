import type { Readable } from 'node:stream';
import { config } from './config.js';
import { LocalStorage } from './storage-local.js';
import { S3Storage } from './storage-s3.js';

export interface StorageObject {
  key: string;
  size: number;
  lastModified?: Date;
}

export interface ReadStreamResult {
  stream: Readable;
  size: number;
  contentType?: string;
}

export interface Storage {
  uploadFile(key: string, body: Buffer | string, contentType?: string): Promise<void>;
  downloadFile(key: string, destPath: string): Promise<void>;
  downloadDirectory(prefix: string, destDir: string): Promise<void>;
  listObjects(prefix: string): Promise<StorageObject[]>;
  exists(key: string): Promise<boolean>;
  getPresignedUrl(key: string, expiresIn?: number): Promise<string | null>;
  openReadStream(key: string): Promise<ReadStreamResult>;
}

let cached: Storage | null = null;

export function getStorage(): Storage {
  if (cached) return cached;
  cached = config.storageBackend === 'local'
    ? new LocalStorage(config.localStoragePath)
    : new S3Storage();
  return cached;
}

export function resetStorageForTests(): void {
  cached = null;
}

export const MIME_TYPES: Record<string, string> = {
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

export function getMimeType(filePath: string): string {
  const idx = filePath.lastIndexOf('.');
  if (idx < 0) return 'application/octet-stream';
  return MIME_TYPES[filePath.slice(idx).toLowerCase()] || 'application/octet-stream';
}
