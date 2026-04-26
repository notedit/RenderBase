import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  renderMedia, selectComposition,
  type Codec, type AudioCodec, type X264Preset, type VideoImageFormat,
} from '@remotion/renderer';
import { Sentry } from '../shared/sentry.js';
import { ensureBrowser } from './browser.js';
import { getBundlePath } from './cache.js';
import { getStorage } from '../shared/storage.js';
import { getPublisher, getRedis } from '../shared/redis.js';
import { config } from '../shared/config.js';

export interface RenderTask {
  renderId: string;
  bundleId: string;
  compositionId: string;
  inputProps: Record<string, unknown>;
  options: Record<string, unknown>;
  callbackUrl?: string;
}

export interface RenderMetadata {
  renderId: string;
  bundleId: string;
  compositionId: string;
  durationMs: number;
  frames: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
  fileSize: number;
  slowestFrames?: Array<{ frame: number; time: number }>;
  completedAt: string;
}

export async function render(task: RenderTask): Promise<RenderMetadata> {
  const {
    renderId, bundleId, compositionId,
    inputProps, options = {},
  } = task;

  const bundlePath = await Sentry.startSpan(
    { name: 'bundle-resolve', op: 'render.bundle', attributes: { bundleId } },
    () => getBundlePath(bundleId),
  );
  const chromeBrowser = await ensureBrowser();

  const composition = await Sentry.startSpan(
    { name: 'select-composition', op: 'render.composition', attributes: { compositionId } },
    () => selectComposition({
      serveUrl: bundlePath,
      id: compositionId,
      inputProps,
      puppeteerInstance: chromeBrowser,
      timeoutInMilliseconds: 15_000,
    }),
  );

  if (options.width) composition.width = options.width as number;
  if (options.height) composition.height = options.height as number;
  if (options.fps) composition.fps = options.fps as number;

  const tmpDir = path.join(config.renderTmpPath, renderId);
  await fs.mkdir(tmpDir, { recursive: true });

  const codec = (options.codec as string) || 'h264';
  const ext = codec === 'vp8' || codec === 'vp9' ? 'webm' : 'mp4';
  const outputPath = path.join(tmpDir, `output.${ext}`);

  const concurrency = (options.concurrency as number | undefined)
    ?? Math.max(1, Math.floor(os.cpus().length * 0.75));

  const startTime = Date.now();
  const redis = getRedis();
  const publisher = getPublisher();

  await redis.hset(`render:${renderId}`, {
    status: 'rendering',
    updatedAt: Date.now().toString(),
  });

  const result = await Sentry.startSpan(
    {
      name: 'remotion-render',
      op: 'render.media',
      attributes: {
        renderId, codec, concurrency,
        frames: composition.durationInFrames,
        width: composition.width,
        height: composition.height,
      },
    },
    () => renderMedia({
      serveUrl: bundlePath,
      composition,
      outputLocation: outputPath,
      inputProps,
      puppeteerInstance: chromeBrowser,

      concurrency,
      codec: codec as Codec,
      audioCodec: ((options.audioCodec as string | undefined) ?? 'mp3') as AudioCodec,
      imageFormat: ((options.imageFormat as string | undefined) ?? 'jpeg') as VideoImageFormat,
      jpegQuality: (options.jpegQuality as number | undefined) ?? 80,
      timeoutInMilliseconds: (options.timeoutMs as number | undefined) ?? 180_000,
      x264Preset: ((options.x264Preset as string | undefined) ?? 'fast') as X264Preset,
      videoBitrate: (options.videoBitrate as `${number}k` | `${number}M` | undefined) ?? null,
      audioBitrate: (options.audioBitrate as `${number}k` | `${number}M` | undefined) ?? null,
      scale: (options.scale as number | undefined) ?? 1,

      chromiumOptions: {
        enableMultiProcessOnLinux: true,
        gl: 'swangle',
        disableWebSecurity: true,
      },

      onProgress: (p) => {
        const progress = {
          renderedFrames: p.renderedFrames,
          totalFrames: composition.durationInFrames,
          percent: Math.round(
            (p.renderedFrames / composition.durationInFrames) * 100
          ),
          stitchStage: p.stitchStage,
        };

        redis.hset(`render:${renderId}`, {
          status: 'rendering',
          progress: JSON.stringify(progress),
          updatedAt: Date.now().toString(),
        });

        publisher.publish(
          `render:${renderId}:progress`,
          JSON.stringify({ type: 'progress', ...progress })
        );
      },
    }),
  );

  const fileBuffer = await fs.readFile(outputPath);
  const storage = getStorage();
  await Sentry.startSpan(
    { name: 'upload-output', op: 'render.upload', attributes: { renderId, fileSize: fileBuffer.length } },
    () => storage.uploadFile(
      `renders/${renderId}/output.${ext}`,
      fileBuffer,
      ext === 'webm' ? 'video/webm' : 'video/mp4'
    ),
  );

  const metadata: RenderMetadata = {
    renderId,
    bundleId,
    compositionId,
    durationMs: Date.now() - startTime,
    frames: composition.durationInFrames,
    fps: composition.fps,
    width: composition.width,
    height: composition.height,
    codec,
    fileSize: fileBuffer.length,
    slowestFrames: result.slowestFrames?.slice(0, 5),
    completedAt: new Date().toISOString(),
  };

  await storage.uploadFile(
    `renders/${renderId}/metadata.json`,
    JSON.stringify(metadata),
    'application/json'
  );

  await fs.rm(tmpDir, { recursive: true, force: true });

  return metadata;
}
