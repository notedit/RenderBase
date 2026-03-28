import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { Sentry } from '../shared/sentry.mjs';
import { ensureBrowser } from './browser.mjs';
import { getBundlePath } from './cache.mjs';
import { uploadFile } from '../shared/s3.mjs';
import { getPublisher, getRedis } from '../shared/redis.mjs';
import { config } from '../shared/config.mjs';

/**
 * Execute a render task:
 * 1. Download/cache bundle
 * 2. Select composition
 * 3. renderMedia() with progress reporting
 * 4. Upload output to Tigris
 * 5. Return metadata
 */
export async function render(task) {
  const {
    renderId, bundleId, compositionId,
    inputProps, options = {},
  } = task;

  const bundlePath = await Sentry.startSpan(
    { name: 'bundle-resolve', op: 'render.bundle', attributes: { bundleId } },
    () => getBundlePath(bundleId),
  );
  const chromeBrowser = await ensureBrowser();

  // Select composition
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

  // Allow overrides
  if (options.width) composition.width = options.width;
  if (options.height) composition.height = options.height;
  if (options.fps) composition.fps = options.fps;

  // Prepare output path
  const tmpDir = path.join(config.renderTmpPath, renderId);
  await fs.mkdir(tmpDir, { recursive: true });

  const codec = options.codec || 'h264';
  const ext = codec === 'vp8' || codec === 'vp9' ? 'webm' : 'mp4';
  const outputPath = path.join(tmpDir, `output.${ext}`);

  const concurrency = options.concurrency
    ?? Math.max(1, Math.floor(os.cpus().length * 0.75));

  const startTime = Date.now();
  const redis = getRedis();
  const publisher = getPublisher();

  // Update status to rendering
  await redis.hset(`render:${renderId}`, {
    status: 'rendering',
    updatedAt: Date.now().toString(),
  });

  // Render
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
      codec,
      audioCodec: options.audioCodec ?? 'mp3',
      imageFormat: options.imageFormat ?? 'jpeg',
      jpegQuality: options.jpegQuality ?? 80,
      timeoutInMilliseconds: options.timeoutMs ?? 180_000,
      x264Preset: options.x264Preset ?? 'fast',
      videoBitrate: options.videoBitrate ?? null,
      audioBitrate: options.audioBitrate ?? null,
      scale: options.scale ?? 1,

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

        // Update Redis hash
        redis.hset(`render:${renderId}`, {
          status: 'rendering',
          progress: JSON.stringify(progress),
          updatedAt: Date.now().toString(),
        });

        // Publish for WebSocket subscribers
        publisher.publish(
          `render:${renderId}:progress`,
          JSON.stringify({ type: 'progress', ...progress })
        );
      },
    }),
  );

  // Upload output to Tigris
  const fileBuffer = await fs.readFile(outputPath);
  await Sentry.startSpan(
    { name: 'upload-output', op: 'render.upload', attributes: { renderId, fileSize: fileBuffer.length } },
    () => uploadFile(
      `renders/${renderId}/output.${ext}`,
      fileBuffer,
      ext === 'webm' ? 'video/webm' : 'video/mp4'
    ),
  );

  // Build metadata
  const metadata = {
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

  // Upload metadata
  await uploadFile(
    `renders/${renderId}/metadata.json`,
    JSON.stringify(metadata),
    'application/json'
  );

  // Cleanup temp files
  await fs.rm(tmpDir, { recursive: true, force: true });

  return metadata;
}
