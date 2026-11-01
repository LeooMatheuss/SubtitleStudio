# Subtitle Studio — notas para agentes

## Stack
- Backend: Node 22 + TypeScript + Fastify, `apps/backend` (ESM, imports com `.js`)
- Frontend: React 19 + Vite + Tailwind v4, `apps/frontend`
- Worker IA: Python 3.14 em `workers/transcription/.venv` (faster-whisper + ctranslate2 + sentencepiece)
- Persistência: SQLite (`better-sqlite3`) atrás de interfaces de repositório
- Processos externos SEMPRE via `services/process.ts` (`spawn` sem shell)

## Comandos
- Typecheck: `npm run typecheck` (raiz)
- Testes: `npm test` (backend), `npm run test:integration` (E2E real), `workers/transcription/.venv/bin/python -m pytest workers/transcription/tests`
- Dev: `./scripts/dev.sh` · Produção local: `./scripts/start.sh` (porta 3000)

## Convenções
- Textos da UI em PT-BR; código e comentários técnicos em inglês ou PT-BR conforme o arquivo
- Não commitar segredos; config via `.env` (ver `.env.example`)
- `av` deve ficar em 18.x (ver docs/adr/0003)
- Modelos de IA ficam em `storage/models` — nunca versionados
- Novos provedores de tradução implementam `TranslationProvider` (`apps/backend/src/modules/translation/provider.ts`)
