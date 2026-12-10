#!/usr/bin/env bash
set -euo pipefail

export PORT="${PORT:-3001}"
export AI_PORT="${AI_PORT:-3002}"
export WEB_PORT="${WEB_PORT:-3000}"
export WORKER_PORT="${WORKER_PORT:-3003}"
localstack_address=$(docker compose --project-directory . -f infra/docker-compose.yml port localstack 4566)
export SQS_ENDPOINT_URL="http://$localstack_address"
log_dir=$(mktemp -d)

node apps/api/dist/main.js > "$log_dir/api.log" 2>&1 &
api_pid=$!
uv run --project services/ai --locked uvicorn app:app --app-dir services/ai \
  --host 127.0.0.1 --port "$AI_PORT" > "$log_dir/ai.log" 2>&1 &
ai_pid=$!
PORT="$WEB_PORT" node apps/web/node_modules/next/dist/bin/next start apps/web \
  --hostname 127.0.0.1 > "$log_dir/web.log" 2>&1 &
web_pid=$!
uv run --project apps/worker --locked python apps/worker/worker.py \
  > "$log_dir/worker.log" 2>&1 &
worker_pid=$!

cleanup() {
  local status=$?
  if (( status != 0 )); then
    tail -n 100 "$log_dir/api.log" "$log_dir/ai.log" "$log_dir/web.log" "$log_dir/worker.log" >&2
  fi
  kill "$api_pid" "$ai_pid" "$web_pid" "$worker_pid" 2>/dev/null || true
  wait "$api_pid" "$ai_pid" "$web_pid" "$worker_pid" 2>/dev/null || true
  rm -rf -- "$log_dir"
}
trap cleanup EXIT

for attempt in {1..30}; do
  if ! kill -0 "$api_pid" "$ai_pid" "$web_pid" "$worker_pid" 2>/dev/null; then
    echo "A service exited during startup." >&2
    exit 1
  fi
  if curl -fs --max-time 2 "http://127.0.0.1:$PORT/health" >/dev/null &&
     curl -fs --max-time 2 "http://127.0.0.1:$AI_PORT/health" >/dev/null &&
     curl -fs --max-time 2 "http://127.0.0.1:$WEB_PORT/api/health" >/dev/null &&
     curl -fs --max-time 2 "http://127.0.0.1:$WORKER_PORT/health" >/dev/null; then
    pnpm smoke
    exit 0
  fi
  sleep 1
done

echo "Timed out waiting for the services." >&2
exit 1
