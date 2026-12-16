#!/usr/bin/env bash
set -eu
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
python3 -u draft_worker.py >>/tmp/newsroom-draft-worker.log 2>&1 &
worker_pid=$!
node ../newsroom-worker/local.mjs >>/tmp/newsroom-admin.log 2>&1 &
admin_pid=$!
trap 'kill "$worker_pid" "$admin_pid" 2>/dev/null || true; wait "$worker_pid" "$admin_pid" 2>/dev/null || true' EXIT
python3 -u server.py >>/tmp/newsroom-server.log 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' INT TERM
wait "$server_pid"
