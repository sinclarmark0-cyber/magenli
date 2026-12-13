#!/bin/sh
# =============================================================================
# Unified container entrypoint: starts Worker, Backend, and Caddy
# Handles graceful shutdown of all processes on SIGTERM/SIGINT
# =============================================================================
set -e

WORKER_PID=""
BACKEND_PID=""
CADDY_PID=""

cleanup() {
  echo "[entrypoint] Received shutdown signal, stopping all processes..."
  [ -n "$CADDY_PID" ]   && kill "$CADDY_PID"   2>/dev/null
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null
  [ -n "$WORKER_PID" ]  && kill "$WORKER_PID"  2>/dev/null
  wait
  echo "[entrypoint] All processes stopped."
  exit 0
}

trap cleanup SIGTERM SIGINT

# ---------------------------------------------------------------------------
# 1. Run Prisma migrations (idempotent)
# ---------------------------------------------------------------------------
echo "[entrypoint] Running database migrations..."
cd /app/apps/backend
# Use prisma binary directly from root node_modules (pnpm exec won't work
# because the production image doesn't have a full pnpm workspace setup)
/app/node_modules/.bin/prisma migrate deploy 2>&1 || echo "[entrypoint] Migration warning (may be first run)"
cd /app

# ---------------------------------------------------------------------------
# 2. Start Worker (background)
# ---------------------------------------------------------------------------
echo "[entrypoint] Starting worker..."
node \
  --max-old-space-size=150 \
  --optimize-for-size \
  --gc-interval=100 \
  /app/apps/worker/dist/main.js &
WORKER_PID=$!

# ---------------------------------------------------------------------------
# 3. Start Backend API (background)
# ---------------------------------------------------------------------------
echo "[entrypoint] Starting backend..."
node \
  --max-old-space-size=200 \
  --optimize-for-size \
  --gc-interval=100 \
  /app/apps/backend/dist/main.js &
BACKEND_PID=$!
cd /app

# ---------------------------------------------------------------------------
# 4. Wait for backend to be ready before starting Caddy
# ---------------------------------------------------------------------------
echo "[entrypoint] Waiting for backend to be ready..."
for i in $(seq 1 30); do
  if wget -q --spider http://localhost:3000/api/health 2>/dev/null; then
    echo "[entrypoint] Backend is ready."
    break
  fi
  if [ "$i" = "30" ]; then
    echo "[entrypoint] WARNING: Backend not ready after 60s, starting Caddy anyway."
  fi
  sleep 2
done

# ---------------------------------------------------------------------------
# 5. Start Caddy (background, so we can monitor all processes)
# ---------------------------------------------------------------------------
echo "[entrypoint] Starting Caddy..."
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
CADDY_PID=$!

echo "[entrypoint] All services started. PIDs: worker=$WORKER_PID backend=$BACKEND_PID caddy=$CADDY_PID"

# ---------------------------------------------------------------------------
# 6. Monitor: if ANY process exits, shut down the container
# ---------------------------------------------------------------------------
while true; do
  # Check if any process has exited
  if [ -n "$WORKER_PID" ] && ! kill -0 "$WORKER_PID" 2>/dev/null; then
    echo "[entrypoint] Worker (PID $WORKER_PID) has exited!"
    cleanup
  fi
  if [ -n "$BACKEND_PID" ] && ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "[entrypoint] Backend (PID $BACKEND_PID) has exited!"
    cleanup
  fi
  if [ -n "$CADDY_PID" ] && ! kill -0 "$CADDY_PID" 2>/dev/null; then
    echo "[entrypoint] Caddy (PID $CADDY_PID) has exited!"
    cleanup
  fi
  sleep 5
done
