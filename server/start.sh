#!/usr/bin/env bash
set -eu
./node_modules/.bin/tsx server/main.ts &
api_pid=$!
./node_modules/.bin/next start --hostname 0.0.0.0 --port "${PORT:-3000}" &
web_pid=$!
trap 'kill "$api_pid" "$web_pid" 2>/dev/null || true' EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
wait -n "$api_pid" "$web_pid"
