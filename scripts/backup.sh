#!/usr/bin/env bash
# Backup do Subtitle Studio (DB-002): banco SQLite + artefatos dos projetos.
#   ./scripts/backup.sh [destino]        (padrão: ./backups/subtitle-studio-AAAAMMDD-HHMMSS)
# O banco é copiado com a API de backup do SQLite (consistente mesmo com o servidor rodando).
# Não copia modelos de IA (baixáveis de novo), temporários nem a pasta "Meus Projetos".
# Restauração: pare o servidor e copie o conteúdo do backup de volta para STORAGE_DIR
# (subtitle-studio.db e projects/); depois inicie normalmente.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

# Lê só STORAGE_DIR/DATABASE_FILE do .env, sem executar o arquivo.
env_value() {
  local key="$1"
  [[ -f .env ]] || return 0
  grep -E "^${key}=" .env | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}
abs() { [[ "$1" = /* ]] && echo "$1" || echo "$ROOT/$1"; }

STORAGE_DIR="$(abs "${STORAGE_DIR:-$(env_value STORAGE_DIR)}")"
[[ "$STORAGE_DIR" == "$ROOT/" ]] && STORAGE_DIR="$ROOT/storage"
DB_FILE="${DATABASE_FILE:-$(env_value DATABASE_FILE)}"
DB_FILE="$(abs "${DB_FILE:-$STORAGE_DIR/subtitle-studio.db}")"
DEST="$(abs "${1:-backups/subtitle-studio-$(date +%Y%m%d-%H%M%S)}")"

[[ -f "$DB_FILE" ]] || { echo "Banco não encontrado: $DB_FILE" >&2; exit 1; }
[[ -e "$DEST" ]] && { echo "Destino já existe: $DEST" >&2; exit 1; }
mkdir -p "$DEST"

node -e '
const Database = require(require.resolve("better-sqlite3", { paths: [process.argv[3]] }));
const db = new Database(process.argv[1], { readonly: true, fileMustExist: true });
db.backup(process.argv[2]).then(() => { db.close(); }).catch((e) => { console.error(e.message); process.exit(1); });
' "$DB_FILE" "$DEST/subtitle-studio.db" "$ROOT/apps/backend"

if [[ -d "$STORAGE_DIR/projects" ]]; then
  cp -a "$STORAGE_DIR/projects" "$DEST/projects"
fi
echo "Backup criado em $DEST"
