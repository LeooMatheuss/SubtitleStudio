# Subtitle Studio — notas para agentes

Antes de qualquer tarefa relevante, leia: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) (como funciona),
[ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md) (regras) e [TECHNICAL_ROADMAP.md](TECHNICAL_ROADMAP.md) (itens e prioridades).

## Stack
- Backend: Node 22 + TypeScript + Fastify, `apps/backend` (ESM, imports com `.js`)
- Frontend: React 19 + Vite + Tailwind v4, `apps/frontend`
- Worker IA: Python 3.14 em `workers/transcription/.venv` (faster-whisper + ctranslate2 + sentencepiece)
- Persistência: SQLite (`better-sqlite3`) atrás de interfaces de repositório
- Processos externos SEMPRE via `services/process.ts` (`spawn` sem shell)

## Comandos
- Typecheck: `npm run typecheck` (raiz)
- Lint: `npm run lint` (Oxlint — o typescript-eslint ainda não suporta TypeScript 7) e `npm run lint:worker` (Ruff, config em `workers/transcription/ruff.toml`)
- Testes: `npm test` (backend + componentes do frontend em jsdom, sem FFmpeg/modelos), `npm run test:integration` (E2E real; `npm run fixtures` prepara a mídia, `REQUIRE_E2E=1` impede o skip), `workers/transcription/.venv/bin/python -m pytest workers/transcription/tests`
- Testes de rota: use `tests/helpers/app.ts` (mesmo wiring de `src/index.ts`)
- Backup: `npm run backup`
- Dev: `./scripts/dev.sh` · Produção local: `./scripts/start.sh` (porta 3000)

## Convenções
- Textos da UI em PT-BR; código e comentários técnicos em inglês ou PT-BR conforme o arquivo
- Não commitar segredos; config via `.env` (ver `.env.example`)
- `av` deve ficar em 18.x (ver docs/adr/0003)
- Modelos de IA ficam em `storage/models` — nunca versionados
- Novos provedores de tradução implementam `TranslationProvider` (`apps/backend/src/modules/translation/provider.ts`)
