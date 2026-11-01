# ADR 0004 — Persistência, fila e retomada

## Decisão
- SQLite via `better-sqlite3`, atrás de interfaces de repositório
  (`ProjectRepository`, `SegmentRepository`, `JobRepository`, `SettingsRepository`)
  para permitir migração futura para PostgreSQL.
- Fila persistida na tabela `jobs`. Na inicialização, jobs `running` voltam para
  `queued` e projetos em etapas ativas voltam visualmente à fila — cada etapa do
  pipeline é **idempotente e retomável por artefatos**: `audio.wav`, `transcript.json`
  e os arquivos de legenda no diretório do projeto.
- Concorrência padrão 1 (configurável), adequada a CPU local.
- Pausar a fila impede o início de novos jobs; cancelar mata o subprocesso em
  execução (a retomada ocorre do último artefato existente).

## Uploads
Streaming direto para `storage/temporary` com hash SHA-256 durante a escrita
(nada de arquivo inteiro em RAM), validação via ffprobe, e só então a criação do
projeto em `storage/projects/<uuid>/`. Duplicados são detectados por hash e
sinalizados (`duplicate_of`), não bloqueados.

## Falhas
Uma falha de projeto nunca derruba a fila: o job vai a `failed` com a mensagem de
erro e o próximo segue. Jobs com falha transitória são reenfileirados uma vez
(`MAX_ATTEMPTS = 2`).
