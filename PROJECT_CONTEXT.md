# PROJECT_CONTEXT — Subtitle Studio

> **Responde:** "O que estamos construindo e como funciona atualmente?"
> Referência descritiva. Normas de engenharia: [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md). Problemas e evolução: [TECHNICAL_ROADMAP.md](TECHNICAL_ROADMAP.md).
>
> **Base de evidências:** investigação sobre `c2c0fd5`, revalidação sobre `e9507c3` e atualização após as correções da branch `fix/ajustes-roadmap` (todas em 2026-12-20). Tudo o que está aqui foi confirmado no código ou em teste, salvo quando marcado como **[não verificado]**.

---

## 1. Identificação do projeto

| Item | Valor |
|---|---|
| Nome | Subtitle Studio (`subtitle-studio`, versão `0.1.0`) |
| Descrição | Aplicação local (servidor + interface web no mesmo computador) que transcreve, traduz e legenda vídeos/áudios com modelos de IA executados offline |
| Problema resolvido | Gerar legendas sincronizadas em PT-BR para vídeos em outros idiomas sem enviar mídia a serviços em nuvem e sem exigir conhecimento de terminal ou de parâmetros de IA |
| Público-alvo | Uso interno (equipe pequena, na própria máquina). Login opcional por senha única; preparado para virar serviço, mas ainda sem contas individuais |
| Estágio | Protótipo funcional de uso pessoal. README declara Fases 1 e 2 concluídas e Fase 3 parcial. CI configurado (GitHub Actions) mas ainda não observado rodando no GitHub; sem releases, sem tags |
| Escopo atual | Importação → extração de áudio → transcrição (Faster-Whisper) → tradução (Ollama, padrão; ou NLLB-200 não comercial) → sincronização → edição visual → exportação SRT/VTT e vídeo com legenda queimada (burn-in) |
| Fora do escopo atual | Execução multiusuário, acesso remoto, SaaS, Windows/macOS (não testados), faixa de legenda selecionável (soft-sub) |

## 2. Visão geral do produto

**O que é:** um "estúdio de legendagem" que roda em `http://localhost:3000`. Um processo Node.js (Fastify) serve a API REST e o frontend React compilado; para IA e mídia ele dispara subprocessos (worker Python e FFmpeg).

**Como funciona (resumo):**
1. O usuário arrasta arquivos para a interface; o upload é gravado em streaming em `storage/temporary`, validado com `ffprobe` e movido para `storage/projects/<uuid>/source.<ext>`.
2. Ao pedir o processamento, um job `process` entra na fila persistida no SQLite.
3. O `QueueRunner` (laço de polling a cada 1,5 s) executa o pipeline: FFmpeg extrai WAV 16 kHz mono → worker Python transcreve com timestamps por palavra → backend segmenta em *cues* → tradução por frases → ajuste de tempos → grava segmentos no banco e SRT/VTT no diretório do projeto.
4. Ao terminar, um job `export` renderiza o vídeo com legenda queimada (libass) em `Meus Projetos/<nome do vídeo>/`.
5. O usuário revisa no editor (player + timeline + lista de segmentos + estilo) e pode clicar em **Salvar vídeo** para renderizar de novo.

**Diferenciais:** 100% local após o download dos modelos; tradução por frase com redistribuição proporcional que preserva timestamps ([ADR 0002](docs/adr/0002-sincronizacao-e-traducao-contextual.md)); fila persistente com retomada por artefatos; escrita atômica do vídeo final.

**Limitações conhecidas (detalhes na seção 13):** senha única (sem contas individuais nem isolamento entre usuários); NLLB-200 é não comercial (opção, não padrão); modelo recarregado a cada tarefa.

## 3. Estado atual de desenvolvimento

Legenda: **V** = implementada e verificada (teste automatizado ou execução nesta investigação); **I** = implementada, não verificada em execução (somente leitura de código); **P** = parcial; **PL** = planejada; **D** = descontinuada.

| Funcionalidade | Estado | Evidência |
|---|---|---|
| Upload multipart em streaming, hash SHA-256, validação ffprobe, detecção de duplicado | V | `uploads/routes.ts`; teste de integração (requer fixture local) |
| Fila persistente (`jobs`), retomada após reinício, 1 nova tentativa (`MAX_ATTEMPTS = 2`) | V | `queue-runner.test.ts` (nova tentativa, exclusão concorrente); retomada após reinício só por leitura de código |
| Extração de áudio (FFmpeg) | V | integração |
| Transcrição Faster-Whisper (tiny…large-v3), VAD, palavras, confiança, deduplicação | V | integração + `test_worker.py` |
| Tradução NLLB-200 por frases com redistribuição | V | integração + `subtitles.test.ts` |
| Tradução via Ollama (`/api/generate`), com timeout `OLLAMA_TIMEOUT_MS` | P/V | Streaming, timeout por inatividade, cancelamento, erros e linhas omitidas testados com servidor local (`translation-and-files.test.ts`); `qwen2.5:7b` real verificado em 15 legendas (2026-12-31, CPU, ~52 s com a carga do modelo); vídeo completo **[não verificado]** |
| Pular tradução quando origem = destino | V | `queue-runner.test.ts` (worker simulado) |
| Ajuste de tempos (sem sobreposição, duração mínima, CPS) e quebra de linhas | V | `subtitles.test.ts` |
| Download SRT/VTT renderizado a partir dos segmentos atuais | V | integração |
| Streaming de mídia com HTTP Range | V | integração |
| Editor: editar texto/tempo, dividir, unir, duplicar, excluir, inserir, deslocar, buscar/substituir | V (backend) / I (UI) | `subtitle-ops.test.ts`, integração; UI não tem testes |
| Estilo por projeto + presets | V (persistência) / I (UI) | integração; `StylePanel.tsx` |
| Burn-in em `Meus Projetos/` com escrita atômica e marcador `.subtitle-studio` | V | `ass.test.ts`, integração |
| Abrir pasta no gerenciador de arquivos (`xdg-open` via `launchDetached`; 501 se indisponível) | I | Linux apenas |
| Download de modelos pela UI (Hugging Face, commit fixo por modelo) | V | Download real do `tiny` com revisão fixada; validação da rota testada |
| Diagnóstico de sistema (`/api/system/info` com cache de 60 s, `scripts/doctor.sh`) | V (API) / I (script) | `routes.test.ts` (cache) |
| Tela **Fila**: listar, pausar, retomar, aviso de memória baixa | V | `queue-routes.test.ts`, `routes.test.ts` + verificação manual (pausar pela tela) |
| Configurações "Idioma de origem padrão" e "Idioma de destino" | V | Aplicadas ao projeto no upload; a tela Novo projeto parte do padrão (`routes.test.ts`, `queue-runner.test.ts`) |
| "Usar o texto anterior como contexto" (`conditionOnPreviousText`) | V | Enviado ao worker (`condition_on_previous_text`); exibido em Configurações |
| "Não iniciar novos vídeos com memória livre abaixo de" (`pauseOnLowMemoryMb`) | V | `QueueRunner.tick` retém jobs; `GET /api/queue` expõe `lowMemory` |
| Backup do banco e dos projetos (`npm run backup`) | V | Testado com storage temporário (integridade `ok`) |
| Exclusão em lote / limpeza por status | I | `DELETE /api/projects` |
| Faixa de legenda selecionável (MKV soft-sub) | PL | README, Fase 3 |
| Lote avançado, controle de recursos, exportação em lote | PL | README, Fase 4 |
| Glossário, diagnóstico ampliado, preparação SaaS | PL | README, Fase 5 |
| `storage/exports/` | D (removido) | Não é mais criado nem exibido; a saída é `OUTPUT_DIR` desde a ADR 0005 |

## 4. Stack tecnológica

Versões **instaladas** (via `npm ls` / `pip list` em 2026-12-20). Ranges declarados usam `^` nos `package.json`; o `package-lock.json` é versionado.

| Camada | Tecnologia | Versão |
|---|---|---|
| Runtime | Node.js | 22.23.5 local; `engines` exige `>=20.11`; `install.sh` exige ≥ 20 |
| Linguagem | TypeScript (strict, `noUncheckedIndexedAccess`) | 7.0.2 |
| API | Fastify / @fastify/multipart / @fastify/static | 5.12.7 / 10.1.6 / 11.0.0 |
| Validação | Zod | 4.6.7 |
| Banco | better-sqlite3 (SQLite, WAL) | 13.0.3 |
| Config | dotenv | 18.0.9 |
| Testes backend | Vitest; tsx (dev) | 5.0.5; 4.23.15 |
| Frontend | React / React Router / Vite / Tailwind CSS / lucide-react | 19.3.1 / 7.18.8 / 8.4.4 / 4.3.3 / 1.61.0 (React Router e Vite atualizados por `npm audit fix`) |
| Worker IA | Python | 3.14.4 local (README diz "3.10+" — **[não verificado]** em 3.10) |
| Transcrição | faster-whisper / ctranslate2 / av (fixado) / onnxruntime (transitivo, VAD) | 1.2.1 / 4.8.3 / 18.1.0 / 1.31.1 |
| Tradução | NLLB-200-distilled-600M CT2 int8 + sentencepiece | sentencepiece 0.2.2 |
| Modelos | huggingface-hub; filelock (transitiva, piso `>=4.3.0` por segurança) | 1.33.0 (range `>=0.21,<2`); 4.7.0 |
| Hardware | psutil | 7.2.2 |
| Testes worker | pytest | 9.1.1 |
| Mídia | FFmpeg/ffprobe com libass | 8.0.1 local (README: ≥ 5) |
| Opcional | Ollama (LLM local) | externo, não instalado pelo projeto |

CI: GitHub Actions (`.github/workflows/ci.yml`). Lint: Oxlint (TS/React) e Ruff (Python); sem formatador automático. Docker: `Dockerfile` multi-stage + `compose.yaml` (perfil opcional `ollama`). Não existem: ORM, cache externo, fila externa, contas de usuário.

## 5. Arquitetura do sistema

**Modelo:** monólito modular local (npm workspaces) + worker de IA em processo efêmero. Sem rede além de loopback (exceto download de modelos e Ollama opcional).

```mermaid
flowchart LR
  UI["Frontend React (SPA)\napps/frontend"] -- "HTTP /api (polling)" --> API
  subgraph Node["Processo Node.js (apps/backend)"]
    API["Fastify: rotas + hook Host/Origin + error handler"]
    Q["QueueRunner\n(loop 1,5 s)"]
    SUB["modules/subtitles\nsegmentação, timing, SRT/VTT/ASS"]
    REPO["Repositórios\n(interfaces + SQLite)"]
    API --> REPO
    API --> Q
    Q --> SUB
    Q --> REPO
  end
  REPO --> DB[("SQLite\nstorage/subtitle-studio.db")]
  Q -- "spawn, stdin JSON / stdout JSONL" --> W["Worker Python\nworkers/transcription/main.py"]
  Q -- spawn --> FF["ffmpeg / ffprobe"]
  Q -- "HTTP (opcional)" --> OL["Ollama :11434"]
  W --> M[("storage/models")]
  W -. "download sob demanda" .-> HF["Hugging Face Hub"]
  Q --> FS[("storage/projects/<uuid>/\nMeus Projetos/<nome>/")]
```

**Camadas do backend (`apps/backend/src`):**

| Camada | Local | Responsabilidade |
|---|---|---|
| Entrada | `index.ts` | Carrega config, cria diretórios, abre DB, monta servidor, inicia fila, trata SIGINT/SIGTERM |
| HTTP | `server.ts`, `modules/*/routes.ts`, `modules/projects/media.ts` | Rotas, validação Zod, hook `Host`/`Origin`, handler de erros, SPA estática |
| Orquestração | `modules/queue/runner.ts` | Fila, pipeline, export, cancelamento (`AbortController`) |
| Domínio | `modules/subtitles/*`, `modules/export/ass.ts`, `modules/translation/*` | Algoritmos puros de legenda; provedores de tradução (`TranslationProvider`) |
| Saída | `modules/export/subtitle-files.ts`, `modules/export/output.ts` | SRT/VTT internos (único ponto de gravação) e entregáveis em `OUTPUT_DIR` |
| Integração | `modules/transcription/client.ts`, `modules/media/*`, `services/process.ts` | Worker Python, FFmpeg/ffprobe, execução segura de processos |
| Persistência | `database/*` | Migrations, interfaces de repositório e implementação SQLite |
| Utilitários | `utils/paths.ts`, `utils/errors.ts`, `utils/languages.ts` | `safeJoin`, validação de UUID, saneamento de nomes, `AppError`/`conflict`, lista branca de idiomas |
| Configuração | `config/env.ts` | `.env` → Zod → objeto `AppConfig` com caminhos absolutos |

**Contexto compartilhado:** `AppContext { config, db, settings, queue, log }` é passado às funções `register*Routes`. `ctx.queue` é atribuído **depois** de `buildServer()` — rotas devem acessá-lo de forma preguiçosa (`() => ctx.queue`), como em `projects/routes.ts`, `queue/routes.ts` e `system/routes.ts`.

**Frontend (`apps/frontend/src`):** SPA com `BrowserRouter`; páginas em `pages/` (rotas PT-BR: `/`, `/novo`, `/fila`, `/legendados`, `/projetos`, `/projetos/:id`, `/modelos`, `/configuracoes`); cliente HTTP único em `services/api.ts`; estado local por página com `usePoll` (polling 1,5–60 s); sem biblioteca de estado global; tipos espelhados manualmente em `types.ts`.

**Worker (`workers/transcription`):** `main.py` lê uma requisição JSON do stdin, despacha `system_info | list_models | download_model | transcribe | translate`, emite eventos `progress/result/error` em JSON Lines no stdout; logs no stderr ([ADR 0001](docs/adr/0001-worker-python-subprocess.md)).

## 6. Estrutura do repositório

| Caminho | Finalidade |
|---|---|
| `apps/backend/` | API Fastify, fila, domínio de legendas, persistência. `tests/` (Vitest) e `tests/integration/` (E2E real) |
| `apps/frontend/` | SPA React + Vite + Tailwind. Build em `apps/frontend/dist`, servido pelo backend |
| `workers/transcription/` | Worker Python: `main.py`, `adapters/protocol.py` (protocolo), `services/` (hardware, modelos, transcrição, NLLB), `tests/` |
| `scripts/` | `install.sh` (dependências, venv, build), `start.sh` (produção local), `dev.sh` (backend + Vite), `doctor.sh` (diagnóstico), `fixtures.sh` (mídia do E2E com checksum), `backup.sh` (banco + projetos) |
| `.github/workflows/ci.yml` | CI: typecheck, testes, build, auditoria de dependências |
| `apps/backend/tests/helpers/app.ts` | Servidor de teste com o mesmo wiring de `index.ts` (SQLite `:memory:`, diretórios temporários) |
| `docs/adr/` | ADRs 0001–0006 (decisões vigentes) |
| `docs/assets/logo.svg` | Identidade visual provisória |
| `storage/` | Dados de runtime (DB, projetos, temporários, modelos). Só os `.gitkeep` são versionados |
| `backups/` | Destino padrão do `npm run backup` (ignorado pelo Git) |
| `tests/fixtures/` | Mídia de teste (`jfk.mp4`, `jfk.flac`) — **ignorada pelo Git**; obtida/gerada por `npm run fixtures` (jfk.flac do repositório openai/whisper com SHA-256 conferido; jfk.mp4 gerado pelo FFmpeg) |
| `Meus Projetos/` | Pasta de saída padrão (`OUTPUT_DIR`), ignorada pelo Git. Os 3 projetos de teste antes versionados foram desversionados (ficam no disco e no histórico — DEVOPS-004) |
| `.env.example` | Modelo de configuração (sem segredos) |
| `AGENTS.md` | Notas curtas para agentes (stack, comandos, convenções) |

## 7. Fluxos funcionais

### 7.1 Importação
- **Ator:** usuário (Dashboard ou `/novo`). **Entrada:** 1..N arquivos via `POST /api/uploads` (multipart, campo `files`).
- **Processamento:** para cada parte: nome saneado (`sanitizeDisplayName`), extensão normalizada (`safeExtension`), gravação streaming em `storage/temporary/upload-<uuid><ext>` com SHA-256 incremental; `ffprobe` (JSON); `validateImport` (extensão suportada, contêiner esperado, faixa de áudio obrigatória); `rename` para `storage/projects/<uuid>/source<ext>`; `INSERT` em `projects` com status `imported` e idiomas de origem/destino padrão das Configurações.
- **Regras:** extensões de vídeo `mp4 mkv mov avi webm m4v`, áudio `mp3 wav m4a aac flac ogg`; limite `MAX_UPLOAD_MB` por arquivo e `MAX_BATCH_FILES` (≤ 100) por lote; duplicados por hash **não** são bloqueados, apenas marcados em `duplicate_of`.
- **Saída:** `{ results: [{ filename, ok, projectId?, error?, duplicateOf? }] }` — falha de um arquivo não interrompe os demais (HTTP 200 com `ok:false`).
- **Erros:** temporário removido; mensagem amigável no item; log `warn`.

### 7.2 Processamento (job `process`)
- **Entrada:** `POST /api/projects/:id/process` com `{ sourceLanguage?, model?, provider?, targetLanguage? }` (todos opcionais; idiomas validados por lista branca — `auto` só na origem). Os idiomas efetivos são gravados no projeto no início do processamento.
- **Início:** o `QueueRunner` só inicia um job se a fila não estiver pausada, houver vaga de concorrência e a memória livre (`os.freemem()`) estiver acima de `performance.pauseOnLowMemoryMb`.
- **Processamento** (`QueueRunner.pipeline`), com progresso gravado em `projects.progress/stage_message`:
  1. `preparing_audio`: se não existir `audio.wav`, FFmpeg → WAV 16 kHz mono.
  2. `transcribing`: se não existir `transcript.json`, worker `transcribe` (idioma pedido, modelo, dispositivo, VAD, `condition_on_previous_text`); resultado salvo em `transcript.json`.
  3. Segmentação por palavras (`buildSourceCues`). Zero cues → erro "Nenhuma fala detectada".
  4. `translating`: se idioma base de origem = destino, pula; senão `OllamaTranslationProvider` (padrão) ou `NllbTranslationProvider` (bloqueado se `ALLOW_NONCOMMERCIAL_MODELS=false`); sem provedor explícito no pedido, vale o das configurações (`projects.translation_provider` só registra o último usado).
  5. `syncing`: `fixTiming`, substitui segmentos no banco (transação), grava SRT/VTT em `storage/projects/<id>/` via `writeProjectSubtitles` (idioma fora da lista branca vira `und`); apaga `audio.wav` se `general.autoCleanupAudio`.
  6. Status `awaiting_review` e enfileiramento automático de um job `export`.
- **Retomada:** etapas pulam se o artefato existir (ADR 0004). Na inicialização, jobs `running` → `queued` e projetos em etapa ativa → `queued`.
- **Erros:** exceção → job `queued` (1ª falha, nova tentativa) ou `failed`; cancelamento → `cancelled`; mensagem truncada em 500 caracteres em `projects.error`. Se o projeto foi excluído durante o processamento, o `catch` apenas encerra (o cascade já removeu o job).

### 7.3 Salvamento do vídeo (job `export`)
- **Entrada:** automático após o processamento, ou `POST /api/projects/:id/save`.
- **Processamento:** `unsaved_changes = 0`; resolve/cria `OUTPUT_DIR/<nome>/` (marcador `.subtitle-studio` com o id do projeto; colisões → ` (2)`, ` (3)`); grava SRT/VTT; se houver vídeo, gera `burn.ass` no diretório interno e executa FFmpeg (`libx264 veryfast crf 20`, áudio copiado se compatível, senão AAC 192k) para `.<nome> - legendado.mp4.tmp.mp4` e renomeia ([ADR 0005](docs/adr/0005-saida-de-video.md)).
- **Saída:** status `completed`, `output_folder`, `output_video`, `video_saved_at`.
- **Erros:** projeto volta a `awaiting_review` com `unsaved_changes = 1` e mensagem; o temporário é sempre removido. Export **não** tem nova tentativa automática.

### 7.4 Edição
- `PATCH /api/segments/:id` (texto, tempos, revisão; 404 se não existir, 400 se fim ≤ início) e `POST /api/projects/:id/segments/batch` (`split|merge|delete|duplicate|insert|shift|replace`). Operações em `subtitles/ops.ts` são puras; o resultado substitui todos os segmentos do projeto; marca `unsaved_changes`; regrava SRT/VTT internos.
- `PUT /api/projects/:id/style` mescla o patch ao estilo atual.
- Downloads `GET /api/projects/:id/subtitles/<nome>.<lang>.<srt|vtt>` são sempre renderizados a partir do banco.

### 7.5 Exclusão
- `DELETE /api/projects/:id`: cancela job ativo, apaga linha (cascade em `segments`/`jobs`) e `storage/projects/<id>/`. A pasta em `Meus Projetos` **não** é apagada (entregável do usuário).
- `DELETE /api/projects` com `ids` ou `status`: ignora projetos com job ativo e os informa em `skipped`.

### 7.6 Modelos e diagnóstico
- `GET /api/models` (worker `list_models`), `POST /api/models/download` (validado por Zod; download em background do commit fixado; estado mantido **apenas em memória** no processo Node), `GET /api/system/info` (worker `system_info` + versão do FFmpeg, em cache por 60 s ou até `?refresh=1`; espaço em disco sempre atual).

## 8. Modelo de dados

**Banco:** SQLite em `storage/subtitle-studio.db` (ou `DATABASE_FILE`), `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`. Acesso síncrono via better-sqlite3, somente pelo processo backend.

```mermaid
erDiagram
  projects ||--o{ segments : "ON DELETE CASCADE"
  projects ||--o{ jobs : "ON DELETE CASCADE"
  projects {
    TEXT id PK "UUID v4"
    TEXT name
    TEXT original_filename
    TEXT stored_filename "source.<ext>"
    TEXT file_hash "SHA-256, indexado"
    TEXT duplicate_of "id de outro projeto (sem FK)"
    TEXT status "indexado"
    TEXT source_language "auto | código"
    TEXT target_language "pt-BR padrão"
    TEXT subtitle_style "JSON"
    TEXT output_folder
    TEXT output_video
    INTEGER unsaved_changes
    TEXT created_at "ISO-8601"
  }
  segments {
    TEXT id PK
    TEXT project_id FK
    INTEGER idx
    INTEGER start_ms
    INTEGER end_ms
    TEXT source_text
    TEXT translated_text
    TEXT review_status "pending|reviewed"
  }
  jobs {
    TEXT id PK
    TEXT project_id FK
    TEXT type "process|export"
    TEXT status "queued|running|completed|failed|cancelled"
    TEXT options "JSON"
    INTEGER attempts
  }
  settings {
    TEXT key PK "app_settings"
    TEXT value "JSON validado por Zod"
  }
```

- **Status de projeto:** `imported, queued, preparing_audio, transcribing, translating, syncing, awaiting_review, exporting, completed, failed, cancelled` (`database/types.ts`). Não há `CHECK` no banco; a validação é feita no código.
- **Integridade:** FKs com cascade; não há unicidade de job ativo por projeto no banco (garantida por `activeForProject` no código, sem transação).
- **Migrations:** array `MIGRATIONS` em `database/db.ts`, aplicado em transação, versão em `PRAGMA user_version` (atualmente 3). Somente avanço; sem rollback.
- **Artefatos fora do banco:** `storage/projects/<id>/` contém `source.<ext>`, `audio.wav` (temporário), `transcript.json`, `*.srt/*.vtt`, `burn.ass`. Esses arquivos são parte do estado (retomada).
- **Configurações:** uma única linha `settings.app_settings` (JSON). Leitura inválida → padrões silenciosamente.
- **Backup:** `npm run backup` (banco pela API de backup do SQLite + `storage/projects/`). **Retenção:** dados permanecem até exclusão manual.
- **Integridade de enums:** `status`, `type` e `review_status` não têm `CHECK` (adicionar exigiria reconstruir as tabelas); a validação é do código (Zod + tipos). Decisão registrada no roadmap §9.

## 9. APIs e integrações

**API interna:** REST JSON sob `/api`, sem versionamento. Com `APP_PASSWORD`, tudo exige sessão exceto `/api/health` e `/api/auth/{status,login,logout}` (401 `unauthorized`). Lista completa de rotas no [README](README.md#api-rest). Contrato atual (coberto por `apps/backend/tests/routes.test.ts`):

| Aspecto | Comportamento |
|---|---|
| Proteção | Servidor em `127.0.0.1`; hook `onRequest` recusa `Host` ausente ou fora de `ALLOWED_HOSTS` e, em `POST/PATCH/PUT/DELETE`, `Origin` cujo host não está nessa lista (inclusive `null`) → 403. Sem `Origin` (curl, scripts) é aceito |
| Erros | `{ error: <código>, message: <texto PT-BR> }`; 400 validação (`validation_error`, `invalid_timing`, `timing_overlap`…), 404 inexistente, 409 conflito (`already_queued`, `not_running`), 501 `open_folder_unavailable`, 500 sempre `internal_error` |
| Validação | Zod em `body`/`query`; idiomas por lista branca; `GET /api/projects` com `sort`/`limit`/`offset` inválidos cai nos padrões |
| Histórico | Antes das correções de 2026-12-20 havia 500 em segmento inexistente, `sort` inválido e download sem corpo; erro com HTTP 200; `SQLITE_ERROR` exposto; idioma livre usado em nome de arquivo; `Origin` externo aceito (ver roadmap §8) |

**Integrações externas:**

| Serviço | Uso | Autenticação | Limitações |
|---|---|---|---|
| FFmpeg/ffprobe | Probe, extração de áudio, burn-in | — | Precisa de libass; binário via `FFMPEG_BIN`/`FFPROBE_BIN` |
| Worker Python | Transcrição, tradução, modelos, diagnóstico | — | Novo processo por tarefa; modelo recarregado a cada vez; `/api/system/info` também dispara o worker (a tela de Configurações faz polling a cada 10 s) |
| Hugging Face Hub | Download de `Systran/faster-whisper-<id>` e `JustFrederik/nllb-200-distilled-600M-ct2-int8`, cada um em commit fixo (`revision` em `services/models.py`) | Anônima | Repositório NLLB é de terceiro; atualizar um modelo exige trocar o SHA e retestar |
| Ollama | `POST {OLLAMA_URL}/api/generate`, modelo padrão `qwen2.5:7b` (Apache 2.0); `GET /api/tags` para o aviso de status | — | Opcional; resposta em streaming; timeout por inatividade `OLLAMA_TIMEOUT_MS` (padrão 180 s) + cancelamento; legenda omitida é pedida de novo e, se persistir, fica no original com `lowConfidence` |
| `xdg-open` | Abrir pasta de saída | — | Linux com ambiente gráfico |

## 10. Configuração e execução

**Pré-requisitos:** Linux (Ubuntu 22.04+ citado), Node.js ≥ 20.11, Python 3 com `venv`, FFmpeg com libass, ~1,2 GB para os modelos padrão. GPU CUDA opcional.

```bash
./scripts/install.sh          # verifica deps, cria .env, npm install, venv + pip, build
./scripts/start.sh            # produção local em http://localhost:3000
./scripts/dev.sh              # backend (tsx watch, :3000) + Vite (:5173, proxy /api)
./scripts/doctor.sh           # diagnóstico
```

Modelos: tela **Modelos de IA** ou `echo '{"task":"download_model","params":{"kind":"whisper","id":"small"}}' | workers/transcription/.venv/bin/python workers/transcription/main.py`.

**Variáveis de ambiente** (`.env` na raiz; validadas em `config/env.ts`; caminhos relativos resolvidos a partir da raiz):

| Variável | Padrão | Observação |
|---|---|---|
| `HOST` | `127.0.0.1` | Fora de loopback exige `APP_PASSWORD` (o servidor não inicia sem) |
| `APP_PASSWORD` / `SESSION_SECRET` / `SESSION_TTL_HOURS` / `COOKIE_SECURE` | vazio / gerado / `12` / `false` | Login por senha única (ADR 0006) |
| `ALLOW_NONCOMMERCIAL_MODELS` | `true` | `false` bloqueia o NLLB-200 |
| `PORT` | `3000` | |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Lista separada por vírgula |
| `LOG_LEVEL` | `info` | fatal…trace, silent |
| `STORAGE_DIR` | `./storage` | |
| `MODELS_DIR` | `STORAGE_DIR/models` | |
| `DATABASE_FILE` | `STORAGE_DIR/subtitle-studio.db` | |
| `OUTPUT_DIR` | `./Meus Projetos` | |
| `MAX_UPLOAD_MB` | `10240` | |
| `MAX_BATCH_FILES` | `100` | máx. 100 |
| `PYTHON_BIN` | `./workers/transcription/.venv/bin/python` | |
| `WORKER_DIR` | `./workers/transcription` | |
| `FFMPEG_BIN` / `FFPROBE_BIN` | `ffmpeg` / `ffprobe` | |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | |
| `OLLAMA_TIMEOUT_MS` | `180000` | 1 000 – 3 600 000 |

Nenhuma variável contém segredo hoje. Preferências de processamento (modelo, dispositivo, regras de legenda, concorrência) ficam na tabela `settings`, editadas pela tela **Configurações**.

**Testes:** ver [ENGINEERING_STANDARDS.md §8](ENGINEERING_STANDARDS.md#8-testes-e-qualidade); mídia do E2E com `npm run fixtures`. **Backup:** `npm run backup`. **Build:** `npm run build` (frontend `tsc --noEmit && vite build`; backend `tsc -p tsconfig.build.json` → `apps/backend/dist`). **Docker:** inexistente. **Banco:** criado/migrado automaticamente na inicialização.

## 11. Ambientes

| Ambiente | Existe? | Descrição |
|---|---|---|
| Desenvolvimento | Sim | `scripts/dev.sh`; mesmo `.env` e mesmo `storage/` da produção local |
| Testes | Sim | Unitários/rotas usam SQLite `:memory:` e diretórios temporários; integração usa `STORAGE_DIR` e `OUTPUT_DIR` temporários (removidos ao final) e os modelos reais de `storage/models` (somente leitura) |
| CI | Configurado, não observado | GitHub Actions em `ubuntu-latest` (Node 22, Python 3.14), sem modelos nem E2E. Ainda não executado no GitHub nesta data |
| Homologação | Não | — |
| Produção | Somente "produção local" | `scripts/start.sh` na máquina do usuário. Não há implantação em servidor |

Não há separação de dados entre desenvolvimento e produção local: ambos usam `./storage` salvo configuração explícita.

## 12. Decisões arquiteturais

Decisões formais vivem em `docs/adr/`. Resumo e decisões implícitas identificadas no código:

| ID | Decisão | Contexto / justificativa | Consequências | Alternativas | Situação |
|---|---|---|---|---|---|
| [ADR-0001](docs/adr/0001-worker-python-subprocess.md) | Worker Python como subprocesso por tarefa, protocolo JSON stdin / JSONL stdout | IA em Python, API em Node; isolamento de memória e cancelamento por SIGKILL | Modelo recarregado a cada tarefa (~3–6 s para `small` em CPU) | Servidor RPC/HTTP residente | Vigente |
| [ADR-0002](docs/adr/0002-sincronizacao-e-traducao-contextual.md) | Segmentação por timestamps de palavra; tradução por frase com redistribuição proporcional | Whisper corta frases; traduzir cue a cue perde contexto | Possível desalinhamento interno em frases longas | Cue a cue; retemporização por áudio | Vigente |
| [ADR-0003](docs/adr/0003-modelos-e-licenca.md) | Faster-Whisper `small` INT8 padrão; NLLB-200 600M CT2 int8; `av==18.1.0` | Sem PyTorch; CPU sem CUDA | NLLB é CC-BY-NC (bloqueia uso comercial) | M2M100, MADLAD-400, APIs | Vigente |
| [ADR-0004](docs/adr/0004-persistencia-e-fila.md) | SQLite atrás de repositórios; fila na tabela `jobs`; retomada por artefatos; concorrência 1 | Uso local, simplicidade, futura troca por PostgreSQL | Fila por polling; um único processo | Fila externa | Vigente |
| [ADR-0005](docs/adr/0005-saida-de-video.md) | Burn-in via ASS + libass em `Meus Projetos/`, escrita atômica, marcador de pasta | Entregável visível ao usuário | Re-render completo a cada salvamento | Soft-sub (planejado) | Vigente |
| IMP-01 | Segurança por bind `127.0.0.1` + validação de `Host`/`Origin`; login por senha única opcional e falha fechada fora de loopback (ADR 0006, 2026-12-20) | Uso interno, preparado para serviço | Sem contas individuais | Contas + papéis (AUTH-002) | Vigente |
| IMP-02 | Atualização da UI por polling HTTP (`usePoll`), sem WebSocket/SSE | Simplicidade | Carga constante, inclusive disparos do worker em `/api/system/info` | SSE | Vigente, implícita |
| IMP-03 | Migrations embutidas em código (`MIGRATIONS[]` + `user_version`) | Sem ferramenta extra | Sem rollback; ordem é contrato | Ferramenta de migração | Vigente, implícita |
| IMP-04 | Monorepo npm workspaces; backend serve o build do frontend na mesma porta | Uma porta, um processo | Frontend precisa ser buildado antes de `start.sh` | Servidores separados | Vigente, implícita |

Recomendações de mudança **não** estão nesta tabela; ficam no roadmap até serem aprovadas.

## 13. Restrições e limitações

- **Plataforma:** apenas Linux testado (`xdg-open`, scripts bash, caminhos POSIX). Windows/macOS **[não verificado]**.
- **Segurança:** senha única opcional; sem login, qualquer processo local do usuário pode chamar a API. Sem contas individuais, papéis nem isolamento entre clientes. `npm audit` e `pip-audit` sem achados (2026-12-20).
- **Licença:** NLLB-200 é CC-BY-NC 4.0 — proíbe uso comercial (deixou de ser o padrão em 2026-12-20); o NLLB só tem `por_Latn` (não distingue PT-BR/PT-PT).
- **Desempenho:** modelo carregado a cada job; concorrência máx. 4 (padrão 1); upload limitado a 10 GB/arquivo; respostas Range limitadas a 8 MB.
- **Robustez:** estado de downloads de modelo é só em memória (perdido ao reiniciar; download não cancelável); jobs `export` não têm nova tentativa automática (o usuário refaz com **Salvar vídeo**).
- **Operação:** backup manual por script (sem agendamento); sem rotação de logs (stdout do Fastify/pino); sem métricas; CI sem o E2E real.
- **Funcionalidades ausentes:** soft-sub, glossário, lote avançado.
- **Compatibilidade Python:** o README pede 3.10+ e o `install.sh` não confere a versão; só 3.14 foi testado **[não verificado em 3.10–3.13]**.

## 14. Glossário

| Termo | Significado |
|---|---|
| Projeto | Um arquivo importado e todo o seu estado (registro `projects` + diretório `storage/projects/<id>`) |
| Segmento | Linha da tabela `segments`: uma legenda editável (início, fim, texto original, texto traduzido) |
| Cue | Unidade de legenda em memória (`Cue`/`EditableCue`); vira segmento ao ser persistida |
| Transcript segment | Segmento bruto do Whisper, com palavras e timestamps (`transcript.json`) |
| Unidade/frase | Grupo de cues consecutivos traduzido junto (`groupIntoUnits`) |
| Job | Item da fila (`process` ou `export`) |
| Burn-in | Legenda desenhada nos pixels do vídeo (não removível) |
| Soft-sub | Faixa de legenda selecionável no contêiner (planejado) |
| ASS | Formato Advanced SubStation Alpha, usado para levar o estilo ao FFmpeg/libass |
| CPS | Caracteres por segundo (velocidade de leitura) |
| VAD | Voice Activity Detection (Silero), ignora silêncio |
| NLLB | "No Language Left Behind", modelo de tradução da Meta |
| CT2 | CTranslate2, runtime de inferência usado por Faster-Whisper e NLLB |
| Meus Projetos | Pasta de saída visível (`OUTPUT_DIR`) |
| Marcador | Arquivo `.subtitle-studio` com o id do projeto dono da pasta de saída |
| `unsaved_changes` | Indica edições ainda não renderizadas no vídeo salvo |

## 15. Referências

- Internas: [README.md](README.md), [AGENTS.md](AGENTS.md), [docs/adr/](docs/adr), [.env.example](.env.example).
- Fastify: https://fastify.dev/docs/latest/
- Zod: https://zod.dev/
- better-sqlite3: https://github.com/WiseLibs/better-sqlite3
- faster-whisper: https://github.com/SYSTRAN/faster-whisper
- CTranslate2: https://opennmt.net/CTranslate2/
- NLLB-200 (licença CC-BY-NC 4.0): https://huggingface.co/facebook/nllb-200-distilled-600M
- FFmpeg filtro `ass`/libass: https://ffmpeg.org/ffmpeg-filters.html#ass
- Ollama API: https://github.com/ollama/ollama/blob/main/docs/api.md
- OWASP Top 10: https://owasp.org/Top10/
- LGPD (Lei 13.709/2018): https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
