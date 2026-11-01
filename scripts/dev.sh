#!/usr/bin/env bash
# Modo desenvolvimento: backend (tsx watch) + frontend (vite, proxy /api -> :3000).
set -euo pipefail
cd "$(dirname "$0")/.."

trap 'kill 0' EXIT
npm run dev -w apps/backend &
npm run dev -w apps/frontend &
wait
