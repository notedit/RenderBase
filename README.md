# RenderBase — 通用 Remotion 视频渲染基座

> 自托管、通用、快速的 Remotion 视频渲染平台
> 支持任意 Bundle / 任意模板 / Scale-to-zero

## Architecture

```
┌──────────────────────────┐
│    API Server (Fly.io)   │
│  POST /v1/render         │
│  GET  /v1/render/:id     │
│  WS   /v1/ws/:id         │
│  POST /v1/bundles        │
│  GET  /v1/download/:id   │
└──────┬──────────┬────────┘
       │          │
  ┌────▼───┐  ┌───▼──────────┐
  │ Valkey │  │   Tigris     │
  │(Redis) │  │ (S3 Storage) │
  └────┬───┘  └───┬──────────┘
       │          │
  ┌────▼──────────▼──┐
  │  Render Worker   │
  │  Remotion SSR    │
  │  Chrome Pool     │
  │  auto_stop=      │
  │    "suspend"     │
  └──────────────────┘
```

Three Fly.io apps: **API** (always-on, lightweight), **Redis/Valkey** (always-on, persistent), **Worker** (suspend when idle, performance CPU).

## Tech Stack

- **Rendering**: Remotion `renderMedia()` SSR API
- **Platform**: Fly.io (suspend mode for scale-to-zero)
- **Storage**: Tigris (S3-compatible, same-region <5ms)
- **Queue**: BullMQ + Valkey
- **Progress**: WebSocket real-time updates
- **API**: Hono (lightweight Node.js framework)

## Project Structure

```
src/
├── api/                  # API server (port 3000)
│   ├── server.mjs        # Hono app + WebSocket
│   ├── presets.mjs       # preview / standard / hq
│   ├── ws.mjs            # WebSocket progress handler
│   └── routes/
│       ├── render.mjs    # POST/GET /v1/render
│       ├── bundles.mjs   # POST/GET /v1/bundles
│       └── download.mjs  # GET /v1/download/:id
├── worker/               # Render worker (port 8080)
│   ├── index.mjs         # BullMQ consumer + health check
│   ├── render.mjs        # Core render logic
│   ├── browser.mjs       # Chrome instance management
│   └── cache.mjs         # Bundle local cache
└── shared/               # Shared utilities
    ├── config.mjs        # Environment config
    ├── redis.mjs         # ioredis connection
    ├── s3.mjs            # S3/Tigris client
    └── queue.mjs         # BullMQ queue
infra/                    # Deployment configs
├── Dockerfile.api
├── Dockerfile.worker
├── fly.api.toml
├── fly.worker.toml
└── fly.redis.toml
```

## Quick Start

```bash
# Install dependencies
npm install

# Set environment variables
cp .env.example .env
# Edit .env with your Redis URL, Tigris credentials, etc.

# Start API server
npm run api

# Start render worker (separate terminal)
npm run worker
```

## API

### Submit Render
```bash
curl -X POST http://localhost:3000/v1/render \
  -H "Content-Type: application/json" \
  -d '{
    "compositionId": "MyVideo",
    "bundleId": "default",
    "inputProps": { "title": "Hello World" },
    "options": { "preset": "standard" }
  }'
# → { "renderId": "abc123", "status": "queued" }
```

### Check Status
```bash
curl http://localhost:3000/v1/render/abc123
# → { "renderId": "abc123", "status": "completed", "result": {...} }
```

### Download Video
```bash
curl -L http://localhost:3000/v1/download/abc123 -o video.mp4
```

### Upload Bundle
```bash
curl -X POST http://localhost:3000/v1/bundles \
  -F "bundle=@my-bundle.tar.gz" \
  -F "bundleId=my-template"
```

### Real-time Progress (WebSocket)
```javascript
const ws = new WebSocket('ws://localhost:3000/v1/ws/abc123');
ws.onmessage = (e) => console.log(JSON.parse(e.data));
// → { type: "progress", percent: 45, renderedFrames: 135, totalFrames: 300 }
// → { type: "completed", url: "/v1/download/abc123", durationMs: 12500 }
```

## Render Presets

| Preset | Image | Quality | x264 | Audio | Scale |
|--------|-------|---------|------|-------|-------|
| preview | jpeg | 60 | ultrafast | mp3 | 0.5 |
| standard | jpeg | 80 | fast | mp3 | 1.0 |
| hq | png | — | medium | aac | 1.0 |

## Deployment

Each component deploys as a separate Fly.io app. See `infra/` for configs.

```bash
# Deploy API
fly deploy -c infra/fly.api.toml

# Deploy Worker
fly deploy -c infra/fly.worker.toml

# Deploy Redis
fly deploy -c infra/fly.redis.toml
```
