#!/usr/bin/env bash
# Inicia o Subtitle Studio (backend + interface na mesma porta).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d apps/frontend/dist ]; then
  echo "Frontend ainda não compilado. Rode ./scripts/install.sh primeiro."
  exit 1
fi
if [ ! -d apps/backend/dist ]; then
  npm run build -w apps/backend
fi

exec npm run start -w apps/backend
