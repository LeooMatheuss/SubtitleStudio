#!/usr/bin/env bash
# Instalação do Subtitle Studio no Ubuntu Linux.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Verificando dependências do sistema"
missing=0
for cmd in node npm python3 ffmpeg ffprobe; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "   FALTANDO: $cmd"
    missing=1
  else
    echo "   ok: $cmd ($(command -v "$cmd"))"
  fi
done
if [ "$missing" -eq 1 ]; then
  echo
  echo "Instale os pacotes ausentes. No Ubuntu 24.04+:"
  echo "  sudo apt update && sudo apt install -y nodejs npm python3 python3-venv ffmpeg"
  exit 1
fi

NODE_MAJOR=$(node -v | cut -d. -f1 | tr -d v)
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERRO: Node.js >= 20 necessário (encontrado $(node -v))"
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "==> Criado .env a partir de .env.example"
fi

echo "==> Instalando dependências Node.js (backend + frontend)"
npm install

echo "==> Criando ambiente virtual Python"
python3 -m venv workers/transcription/.venv
workers/transcription/.venv/bin/pip install --upgrade pip -q
workers/transcription/.venv/bin/pip install -q -r workers/transcription/requirements.txt

mkdir -p storage/{projects,temporary,exports,models}

echo "==> Compilando frontend e backend"
npm run build

echo
echo "Instalação concluída."
echo
echo "Próximos passos:"
echo "  1. Baixe os modelos de IA (obrigatório na 1ª vez):"
echo "       cd workers/transcription"
echo "       echo '{\"task\":\"download_model\",\"params\":{\"kind\":\"whisper\",\"id\":\"small\"}}' | .venv/bin/python main.py"
echo "       echo '{\"task\":\"download_model\",\"params\":{\"kind\":\"translation\",\"id\":\"nllb-200-distilled-600M\"}}' | .venv/bin/python main.py"
echo "     (ou baixe pela interface em 'Modelos de IA')"
echo "  2. Inicie: ./scripts/start.sh"
echo "  3. Abra:  http://localhost:3000"
