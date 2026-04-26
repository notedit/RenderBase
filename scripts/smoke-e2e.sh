#!/usr/bin/env bash
# End-to-end smoke test against a running RenderBase API + worker.
#
# Prereqs:
#   - Redis reachable at $REDIS_URL (default redis://localhost:6379)
#   - API server and worker started against the same storage backend, e.g.:
#       STORAGE_BACKEND=local LOCAL_STORAGE_PATH=/tmp/rb-test \
#         BUNDLE_CACHE_PATH=/tmp/rb-test-bundles \
#         RENDER_TMP_PATH=/tmp/rb-test-renders \
#         REDIS_URL=redis://localhost:6379 \
#         npm run api    # in one terminal
#       (same env)        npm run worker # in another terminal
#   - Bundle built: `npm run build:fixture` produces test/fixtures/hello-bundle/hello.tar.gz
#
# Usage:
#   scripts/smoke-e2e.sh [api_base_url]   (default http://localhost:3000)

set -euo pipefail

API="${1:-http://localhost:3000}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUNDLE_TAR="$ROOT/test/fixtures/hello-bundle/hello.tar.gz"
BUNDLE_ID="${BUNDLE_ID:-hello-smoke}"
OUT_FILE="${OUT_FILE:-/tmp/rb-smoke-out.mp4}"

if [ ! -f "$BUNDLE_TAR" ]; then
  echo "Missing $BUNDLE_TAR — run 'npm run build:fixture' first" >&2
  exit 1
fi

echo "==> Health"
curl -fsS "$API/health" | tee /dev/stderr; echo

echo "==> Upload bundle ($BUNDLE_ID)"
curl -fsS -X POST "$API/v1/bundles" \
  -F "bundle=@$BUNDLE_TAR" \
  -F "bundleId=$BUNDLE_ID" | tee /dev/stderr; echo

echo "==> Submit render"
RENDER_ID=$(curl -fsS -X POST "$API/v1/render" \
  -H "Content-Type: application/json" \
  -d "{\"compositionId\":\"Hello\",\"bundleId\":\"$BUNDLE_ID\",\"inputProps\":{\"title\":\"Smoke\"},\"options\":{\"preset\":\"preview\"}}" \
  | python3 -c "import sys, json; print(json.load(sys.stdin)['renderId'])")
echo "renderId=$RENDER_ID"

echo "==> Poll status"
for i in $(seq 1 60); do
  STATUS=$(curl -fsS "$API/v1/render/$RENDER_ID" | python3 -c "import sys, json; print(json.load(sys.stdin).get('status','?'))")
  echo "[$i] $STATUS"
  case "$STATUS" in
    completed) break ;;
    failed)    echo "Render failed" >&2; exit 1 ;;
  esac
  sleep 2
done
[ "$STATUS" = "completed" ] || { echo "Timed out" >&2; exit 1; }

echo "==> Download"
curl -fsSL "$API/v1/download/$RENDER_ID" -o "$OUT_FILE"
ls -l "$OUT_FILE"
file "$OUT_FILE" | grep -qi "ISO Media" || { echo "Output is not a valid MP4" >&2; exit 1; }

echo "==> SMOKE OK ($OUT_FILE)"
