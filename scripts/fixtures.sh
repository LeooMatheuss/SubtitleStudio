#!/usr/bin/env bash
# Prepara a mídia de teste do E2E (tests/fixtures/). Idempotente; não usa sudo.
#   jfk.flac — amostra pública de fala (11 s, inglês) do repositório openai/whisper (tests/jfk.flac)
#   jfk.mp4  — gerado localmente: vídeo preto 320x240 + o áudio do jfk.flac
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/tests/fixtures"
FLAC_URL="https://github.com/openai/whisper/raw/main/tests/jfk.flac"
# Checksum do arquivo usado no desenvolvimento (referência para detectar troca do arquivo de origem).
FLAC_SHA256="63a4b1e4c1dc655ac70961ffbf518acd249df237e5a0152faae9a4a836949715"
FFMPEG="${FFMPEG_BIN:-ffmpeg}"
FFPROBE="${FFPROBE_BIN:-ffprobe}"

mkdir -p "$DIR"

if [[ ! -f "$DIR/jfk.flac" ]]; then
  echo "Baixando jfk.flac de $FLAC_URL"
  curl -fsSL --proto '=https' -o "$DIR/jfk.flac.part" "$FLAC_URL"
  mv "$DIR/jfk.flac.part" "$DIR/jfk.flac"
fi

actual="$(sha256sum "$DIR/jfk.flac" | cut -d' ' -f1)"
if [[ "$actual" != "$FLAC_SHA256" ]]; then
  echo "ERRO: checksum de jfk.flac diferente do esperado." >&2
  echo "  esperado: $FLAC_SHA256" >&2
  echo "  obtido:   $actual" >&2
  echo "Apague tests/fixtures/jfk.flac e rode de novo, ou revise a origem do arquivo." >&2
  exit 1
fi
echo "jfk.flac OK"

if [[ ! -f "$DIR/jfk.mp4" ]]; then
  echo "Gerando jfk.mp4 com $FFMPEG"
  duration="$("$FFPROBE" -v error -show_entries format=duration -of default=nw=1:nk=1 "$DIR/jfk.flac")"
  "$FFMPEG" -hide_banner -loglevel error -nostdin -y \
    -f lavfi -i "color=c=black:s=320x240:r=25" -i "$DIR/jfk.flac" \
    -t "$duration" -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 128k "$DIR/jfk.mp4.part.mp4"
  mv "$DIR/jfk.mp4.part.mp4" "$DIR/jfk.mp4"
fi
echo "jfk.mp4 OK — rode: REQUIRE_E2E=1 npm run test:integration"
