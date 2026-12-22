#!/bin/sh
# The worker and the server must share a secret; fall back to the signing secret like the server does.
export WORKER_SECRET="${WORKER_SECRET:-$JWT_SECRET}"

# Starts the AI worker (restarting it if it stops) and then the server.
(
  cd /app/apps/worker || exit 1
  while true; do
    MIRRO_API_URL="http://127.0.0.1:${PORT:-4000}" python3 -m mirro_worker
    sleep 2
  done
) &

cd /app/apps/server || exit 1
exec node dist/index.js
