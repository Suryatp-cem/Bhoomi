#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ML_DIR="$ROOT_DIR/ml-service"
ML_HOST="127.0.0.1"
ML_PORT="8000"

cleanup() {
  if [ -n "${ML_PID:-}" ] && kill -0 "$ML_PID" 2>/dev/null; then
    echo "Stopping ML service (pid $ML_PID)..."
    kill "$ML_PID" 2>/dev/null || true
    wait "$ML_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if lsof -nP -iTCP:"$ML_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "ML service already running on http://${ML_HOST}:${ML_PORT} (leaving it running)."
  ML_PID=""
else
  if [ ! -x "$ML_DIR/.venv/bin/uvicorn" ]; then
    echo "ML service not started: missing $ML_DIR/.venv/bin/uvicorn"
    echo "Set it up once: cd ml-service && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt"
    echo "Continuing with Next.js only (ML predictions will be unavailable)..."
    ML_PID=""
  else
    echo "Starting ML service on http://${ML_HOST}:${ML_PORT} ..."
    (
      cd "$ML_DIR"
      ./.venv/bin/uvicorn main:app --host "$ML_HOST" --port "$ML_PORT"
    ) &
    ML_PID=$!
    # brief wait so early startup failures are visible
    sleep 1
    if ! kill -0 "$ML_PID" 2>/dev/null; then
      echo "ML service failed to start (see output above). Continuing with Next.js only..."
      ML_PID=""
    fi
  fi
fi

cd "$ROOT_DIR"
echo "Starting Next.js dev server..."
npm run dev
