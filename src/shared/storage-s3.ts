import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { config } from './config.js';
import type { Storage, StorageObject, ReadStreamResult } from './storage.js';
import { getMimeType } from './storage.js';

export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    const s3Config: S3ClientConfig = { region: config.s3.region };
    if (config.s3.endpoint) s3Config.endpoint = config.s3.endpoint;
    if (config.s3.accessKeyId) {
      s3Config.credentials = {
        accessKeyId: config.s3.accessKeyId,
        secretAccessKey: config.s3.secretAccessKey!,
      };
    }
    this.client = new S3Client(s3Config);
    this.bucket = config.s3.bucket;
  }

  async uploadFile(key: string, body: Buffer | string, contentType = 'application/octet-stream'): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }));
  }

  async downloadFile(key: string, destPath: string): Promise<void> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const bytes = await res.Body!.transformToByteArray();
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.writeFile(destPath, bytes);
  }

  async downloadDirectory(prefix: string, destDir: string): Promise<void> {
    const objects = await this.listObjects(prefix);
    await Promise.all(objects.map(async (obj) => {
      const relativePath = obj.key.slice(prefix.length).replace(/^\//, '');
      if (!relativePath || relativePath.endsWith('/')) return;
      const localPath = path.join(destDir, relativePath);
      await this.downloadFile(obj.key, localPath);
    }));
  }

  async listObjects(prefix: string): Promise<StorageObject[]> {
    const items: StorageObject[] = [];
    let continuationToken: string | undefined;

    do {
      const res = await this.client.send(new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      }));
      if (res.Contents) {
        for (const obj of res.Contents) {
          if (!obj.Key) continue;
          items.push({ key: obj.Key, size: obj.Size ?? 0, lastModified: obj.LastModified });
        }
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);

    return items;
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (err) {
      const name = (err as Error).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return false;
      throw err;
    }
  }

  async getPresignedUrl(key: string, expiresIn = 3600): Promise<string | null> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return getSignedUrl(this.client, command, { expiresIn });
  }

  async openReadStream(key: string): Promise<ReadStreamResult> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return {
      stream: res.Body as Readable,
      size: res.ContentLength ?? 0,
      contentType: res.ContentType ?? getMimeType(key),
    };
  }
}
