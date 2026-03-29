import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type S3ClientConfig,
  type _Object,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const s3Config: S3ClientConfig = {
  region: config.s3.region,
};
if (config.s3.endpoint) {
  s3Config.endpoint = config.s3.endpoint;
}
if (config.s3.accessKeyId) {
  s3Config.credentials = {
    accessKeyId: config.s3.accessKeyId!,
    secretAccessKey: config.s3.secretAccessKey!,
  };
}

export const s3 = new S3Client(s3Config);
const BUCKET = config.s3.bucket;

export async function uploadFile(key: string, body: Buffer | string, contentType = 'application/octet-stream'): Promise<void> {
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
  }));
}

export async function getObject(key: string) {
  return s3.send(new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  }));
}

export async function downloadFile(key: string, destPath: string): Promise<void> {
  const res = await getObject(key);
  const bytes = await res.Body!.transformToByteArray();
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, bytes);
}

export async function listObjects(prefix: string): Promise<_Object[]> {
  const items: _Object[] = [];
  let continuationToken: string | undefined;

  do {
    const res = await s3.send(new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: prefix,
      ContinuationToken: continuationToken,
    }));
    if (res.Contents) items.push(...res.Contents);
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  return items;
}

export async function downloadDirectory(prefix: string, destDir: string): Promise<void> {
  const objects = await listObjects(prefix);
  await Promise.all(objects.map(async (obj) => {
    const relativePath = obj.Key!.slice(prefix.length).replace(/^\//, '');
    if (!relativePath || relativePath.endsWith('/')) return;
    const localPath = path.join(destDir, relativePath);
    await downloadFile(obj.Key!, localPath);
  }));
}

export async function getPresignedUrl(key: string, expiresIn = 3600): Promise<string> {
  const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  return getSignedUrl(s3, command, { expiresIn });
}
