#!/usr/bin/env bash
# Diagnóstico do ambiente do Subtitle Studio.
set -uo pipefail
cd "$(dirname "$0")/.."

ok()   { echo "  [ok] $1"; }
warn() { echo "  [aviso] $1"; }
fail() { echo "  [ERRO] $1"; }

echo "== Sistema"
for cmd in node npm python3 ffmpeg ffprobe; do
  if command -v "$cmd" >/dev/null 2>&1; then
    ok "$cmd -> $(command -v "$cmd")"
  else
    fail "$cmd não encontrado"
  fi
done
ffmpeg -version 2>/dev/null | head -1 | sed 's/^/     /'

echo
echo "== Worker Python"
VENV=workers/transcription/.venv/bin/python
if [ -x "$VENV" ]; then
  ok "venv em workers/transcription/.venv"
  echo '{"task":"system_info"}' | "$VENV" workers/transcription/main.py 2>/dev/null | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
    data = d.get('data', {})
    pkgs = data.get('packages', {})
    for k, v in pkgs.items():
        print(f'  [{\"ok\" if v else \"ERRO\"}] {k}: {v or \"ausente\"}')
    print(f'     CPU: {data.get(\"cpu\",{}).get(\"model\",\"?\")} | threads: {data.get(\"cpu\",{}).get(\"logical_cores\",\"?\")}')
    mem = data.get('memory', {})
    print(f'     RAM livre: {(mem.get(\"available_bytes\",0)/1e9):.1f} GB | modelo recomendado: {data.get(\"recommended_model\",\"?\")}')
    models = data.get('models', {})
    for group in ('whisper','translation'):
        for m in models.get(group, []):
            print(f'  [{\"ok\" if m[\"installed\"] else \"falta\"}] modelo {group}/{m[\"id\"]}')
except Exception as e:
    print(f'  [ERRO] worker não respondeu: {e}')
"
else
  fail "venv ausente — rode ./scripts/install.sh"
fi

echo
echo "== Configuração"
[ -f .env ] && ok ".env presente" || warn ".env ausente (será usado o padrão)"
[ -d storage/models ] && ok "storage/models existe" || warn "storage/models ausente"

echo
echo "== Servidor"
if curl -s -m 2 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
  ok "servidor respondendo em http://localhost:3000"
else
  warn "servidor não está rodando (inicie com ./scripts/start.sh)"
fi
