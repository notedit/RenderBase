import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.mjs';

const s3Config = {
  region: config.s3.region,
};
if (config.s3.endpoint) {
  s3Config.endpoint = config.s3.endpoint;
}
if (config.s3.accessKeyId) {
  s3Config.credentials = {
    accessKeyId: config.s3.accessKeyId,
    secretAccessKey: config.s3.secretAccessKey,
  };
}

export const s3 = new S3Client(s3Config);
const BUCKET = config.s3.bucket;

/** Upload a buffer or stream to S3. */
export async function uploadFile(key, body, contentType = 'application/octet-stream') {
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    Body: body,
    ContentType: contentType,
  }));
}

/** Download an object and return the body stream. */
export async function getObject(key) {
  const res = await s3.send(new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  }));
  return res;
}

/** Download a single file to a local path. */
export async function downloadFile(key, destPath) {
  const res = await getObject(key);
  const bytes = await res.Body.transformToByteArray();
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, bytes);
}

/** List objects under a prefix. Returns array of { Key, Size, LastModified }. */
export async function listObjects(prefix) {
  const items = [];
  let continuationToken;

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

/** Download all objects under a prefix to a local directory. */
export async function downloadDirectory(prefix, destDir) {
  const objects = await listObjects(prefix);
  await Promise.all(objects.map(async (obj) => {
    const relativePath = obj.Key.slice(prefix.length).replace(/^\//, '');
    if (!relativePath || relativePath.endsWith('/')) return;
    const localPath = path.join(destDir, relativePath);
    await downloadFile(obj.Key, localPath);
  }));
}

/** Generate a presigned download URL. */
export async function getPresignedUrl(key, expiresIn = 3600) {
  const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  return getSignedUrl(s3, command, { expiresIn });
}
