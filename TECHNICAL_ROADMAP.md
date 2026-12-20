# TECHNICAL_ROADMAP — Subtitle Studio

> **Responde:** "O que precisa evoluir e quais melhorias foram aprovadas?"
> Referência de planejamento. Estado atual: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Regras: [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md).

---

## 1. Visão geral

**Objetivo.** Centralizar problemas, riscos, dívida técnica e melhorias do projeto, com prioridade, dependências e critérios de aceite verificáveis.

**Situação atual (2026-12-20; investigação sobre `c2c0fd5`, revalidada sobre `e9507c3`).** O pipeline principal (importar → transcrever → traduzir → editar → salvar vídeo) funciona e é coberto por testes unitários (42 Vitest + 7 pytest, todos verdes na revalidação; `npm run typecheck` sem erros) e por um teste E2E real que depende de fixture e modelos locais. Foram encontrados um defeito funcional reproduzido (tela de Fila — corrigido em ENG-001), uma falha de validação com escrita de arquivo fora do diretório previsto, configurações sem efeito, ausência de CI/lint e higiene de repositório (saídas de teste versionadas).

**Aprovações:** apenas ENG-001 foi aprovado (e concluído). Os demais itens foram registrados como **Recomendada** a partir desta investigação. Um item só passa a **Aprovada** por decisão explícita do responsável pelo projeto, registrada na coluna Status com a data.

**Critérios de priorização.** (1) risco à segurança/privacidade e integridade dos dados; (2) funcionalidade existente quebrada; (3) confiança nas mudanças (testes/CI); (4) manutenção; (5) desempenho; (6) novas capacidades. Custo baixo desempata.

| Prioridade | Significado |
|---|---|
| P0 — Crítico | Risco imediato à segurança, integridade dos dados ou operação |
| P1 — Alta | Resolver antes de ampliar o uso ou expor o sistema a outros ambientes |
| P2 — Média | Qualidade, manutenção, eficiência |
| P3 — Baixa | Otimizações e limpeza |
| P4 — Estratégico | Novas capacidades, mudanças estruturais, longo prazo |

**Status possíveis:** Recomendada → Aprovada → Em andamento → Concluída (com evidência) · ou Descartada (com motivo).
Complexidade: **B** baixa (< 1 dia), **M** média (1–3 dias), **A** alta (> 3 dias) — estimativas indicativas, não prazos.

**Regras de atualização.**
1. Novo problema → registrar com próximo ID livre da categoria, status **Recomendada**.
2. Aprovação → mudar status para `Aprovada (AAAA-MM-DD, por <responsável>)`.
3. Conclusão → mover para §8 com evidência (commit, comandos de teste e resultado). Alteração de código sozinha não conclui um item.
4. Ao concluir, atualizar PROJECT_CONTEXT (estado das funcionalidades) e remover a marcação "(lacuna: ID)" do ENGINEERING_STANDARDS.
5. Ideias sem análise não entram como item; podem ir para §9 se forem rejeitadas.
6. Não há datas-alvo: a ordem é dada pelas fases e dependências.

Categorias: `ENG` engenharia/funcional · `SEC` segurança · `DB` dados · `TEST` testes · `DEVOPS` operação/repositório · `PERF` desempenho · `DOC` documentação · `LIC` licenciamento · `FEAT` funcionalidade de produto.

## 2. Diagnóstico técnico atual

### Problemas comprovados
| ID | Resumo | Como foi comprovado |
|---|---|---|
| ENG-005 | Erros fora do contrato: 500 para segmento inexistente, `sort` inválido e `/api/models/download` sem corpo; erro com HTTP 200; `SQLITE_ERROR` exposto | Reproduzido com `app.inject` (revalidação 2026-12-20) |
| SEC-001 | `targetLanguage` aceito como string livre (≤ 10) e usado em `path.join` para gravar SRT/VTT | `POST …/process` com `../../../x` → 200 e valor gravado nas opções do job (reproduzido); escrita do arquivo fora do diretório não executada, deduzida de `runner.writeSubtitleFiles` |
| SEC-002 (parcial) | `Host` ausente e `Origin` de outro site aceitos | Reproduzido com `app.inject`; ataque real via navegador não testado |
| ENG-004 | Idioma de origem/destino padrão, `conditionOnPreviousText` e `pauseOnLowMemoryMb` não têm efeito | Leitura de código (nenhum consumidor) |
| DEVOPS-002 | `Meus Projetos/` versionado e fora do `.gitignore`; teste E2E escreve nessa pasta | `git ls-files`; teste não define `OUTPUT_DIR` |
| DOC-001 | README com informações inconsistentes | Leitura |

### Riscos potenciais (não reproduzidos)
ENG-003 (rejeição não tratada ao excluir projeto em processamento), SEC-002 (exploração CSRF a partir de uma página web real), SEC-003 (modelos sem revisão fixada), SEC-004 (dependências sem auditoria), ENG-008 (Ollama sem timeout).

### Dívida técnica
TEST-001, TEST-002, DEVOPS-001, DEVOPS-003, ENG-006, ENG-007, PERF-001, PERF-002, DB-001 — inventário em §7.

### Melhorias recomendadas
Todos os itens de §3.

### Melhorias aprovadas / em andamento / concluídas
- Concluída: ENG-001 (ver §8).
- Aprovadas ou em andamento: nenhuma.

## 3. Registro de melhorias

Todos registrados em **2026-12-20**, status **Recomendada**, data de conclusão "—", salvo indicação.

### <a id="eng-001"></a>ENG-001 — Corrigir rotas da fila que retornam 500
- **Categoria:** ENG · **Prioridade:** P1 · **Complexidade:** B
- **Descrição:** `registerQueueRoutes` faz `const { db, queue } = ctx` no registro; `ctx.queue` só é atribuído depois de `buildServer()` em `src/index.ts`, então `queue` é `undefined` nas rotas.
- **Motivação / problema:** a tela **Fila** (`/fila`) não carrega e não é possível pausar/retomar a fila. O teste E2E não detecta porque não chama essas rotas.
- **Benefício:** restaura funcionalidade documentada no README.
- **Dependências:** nenhuma (TEST-002 recomendado em conjunto).
- **Módulos:** `apps/backend/src/modules/queue/routes.ts`.
- **Critérios de aceite:** com o wiring de `index.ts`, `GET /api/queue` → 200 `{ paused, running, jobs }`; `POST /api/queue/pause` → 200 e `GET` reflete `paused: true`; `resume` idem.
- **Validação:** teste de rota com `app.inject` reproduzindo a ordem de `index.ts` (falha antes, passa depois) + verificação manual da tela Fila.
- **Status:** Concluída — aprovada em 2026-12-20 pelo responsável do projeto; concluída em 2026-12-20. Evidência em §8.

### ENG-003 — Tornar o tratamento de falhas da fila à prova de exclusão concorrente
- **Categoria:** ENG · **Prioridade:** P1 · **Complexidade:** B
- **Descrição:** `DELETE /api/projects/:id` aborta o job e apaga o projeto (cascade apaga o job) imediatamente. Quando o pipeline termina com `AbortError`, o `catch` de `QueueRunner.execute` chama `jobs.update`/`projects.update`, que lançam "não encontrado após update". Como `execute` é disparado com `void … .finally()`, a rejeição fica sem tratamento.
- **Problema:** no Node 22 uma rejeição não tratada encerra o processo por padrão → servidor cai. **Não reproduzido nesta investigação.**
- **Benefício:** robustez do processo principal.
- **Dependências:** nenhuma.
- **Módulos:** `modules/queue/runner.ts`, possivelmente `modules/projects/routes.ts`.
- **Critérios de aceite:** excluir um projeto durante `transcribing` e durante `exporting` não derruba o processo; nenhum `unhandledRejection` no log; fila continua processando o próximo job.
- **Validação:** primeiro reproduzir (integração ou teste com worker simulado); depois teste de regressão.

### SEC-001 — Validar códigos de idioma e confinar a escrita de legendas
- **Categoria:** SEC · **Prioridade:** P1 · **Complexidade:** B
- **Descrição:** `processSchema` aceita `sourceLanguage`/`targetLanguage` como `z.string().max(10)`. `targetLanguage` é persistido e usado em `path.join(dir, \`${name}.${targetLanguage}.srt\`)` em `runner.writeSubtitleFiles` e `regenerateSubtitleFiles`. Um valor como `../../../x` (10 caracteres) grava fora de `storage/projects/<id>/`.
- **Motivação:** viola ENGINEERING_STANDARDS §4.5/§5 (lista branca + `safeJoin`). Exploração exige acesso à API (loopback); severidade limitada, mas a correção é trivial.
- **Benefício:** elimina escrita arbitrária de arquivos; protege também contra valores inválidos vindos do banco.
- **Dependências:** nenhuma.
- **Módulos:** `projects/routes.ts`, `queue/runner.ts`, `export/output.ts` (usa `detectedLanguage`/`targetLanguage` em nomes).
- **Critérios de aceite:** idiomas validados por regex/enum (`^[a-z]{2,3}(-[A-Z]{2})?$` ou `auto`); todos os nomes de arquivo de legenda montados com `safeJoin`; requisição com `targetLanguage: "../x"` → 400.
- **Validação:** testes unitários de validação + teste de rota.

### DEVOPS-002 — Parar de versionar saídas e isolar o teste E2E
- **Categoria:** DEVOPS · **Prioridade:** P1 · **Complexidade:** B
- **Descrição:** `OUTPUT_DIR` padrão é `./Meus Projetos` dentro do repositório, a pasta não está no `.gitignore` e o commit `175cdbd` versionou 3 projetos de teste (`jfk`, `jfk (2)`, `jfk (3)`, incluindo MP4). O teste de integração não define `OUTPUT_DIR`, então cada execução cria novas pastas no repositório.
- **Problema:** risco de o usuário versionar e publicar no GitHub vídeos e legendas pessoais com `git add .`; ruído no repositório.
- **Benefício:** privacidade e repositório limpo.
- **Dependências:** nenhuma. Remover os arquivos já versionados exige autorização (alteração de conteúdo do repositório).
- **Módulos:** `.gitignore`, `apps/backend/tests/integration/pipeline.test.ts`, `Meus Projetos/`.
- **Critérios de aceite:** `Meus Projetos/` ignorado; teste E2E usa `OUTPUT_DIR` temporário e remove seus diretórios temporários em `afterAll`; `git status` limpo após `npm run test:integration`.
- **Validação:** rodar a integração e conferir `git status`.

### ENG-004 — Fazer as configurações exibidas terem efeito (ou removê-las)
- **Categoria:** ENG · **Prioridade:** P2 · **Complexidade:** M
- **Descrição:** `settings.transcription.language` e `settings.translation.targetLanguage` são editáveis na tela Configurações, mas o upload fixa `sourceLanguage: 'auto'`/`targetLanguage: 'pt-BR'` e o runner só usa opções do job ou do projeto. `conditionOnPreviousText` não é enviado ao worker (que usa `True` por padrão). `performance.pauseOnLowMemoryMb` não é lido por nenhum código. O Dashboard enfileira com `{}`.
- **Problema:** o usuário altera uma preferência e nada muda (comportamento enganoso).
- **Dependências:** decisão de produto: implementar ou remover cada setting.
- **Módulos:** `uploads/routes.ts`, `queue/runner.ts`, `settings/schema.ts`, `frontend/pages/SettingsPage.tsx`, `ImportPage.tsx`, `DashboardPage.tsx`.
- **Critérios de aceite:** para cada setting exibido, existe teste mostrando que alterá-lo muda o comportamento do pipeline; settings sem implementação não aparecem na UI.
- **Validação:** testes unitários do runner com worker simulado + verificação manual.

### ENG-005 — Uniformizar o contrato de erros da API
- **Categoria:** ENG · **Prioridade:** P2 · **Complexidade:** B
- **Descrição:** (a) `PATCH /api/segments/:id` inexistente → 500 (reproduzido); (b) `POST /api/models/download` responde `{ error }` com 200 (reproduzido); (c) `GET /api/projects?sort=<inválido>` gera `ORDER BY undefined` → 500 (reproduzido); (d) `PATCH` de segmento aceita `endMs < startMs`; (e) `/api/models/download` não usa Zod e, sem corpo, lança `TypeError` → 500 (reproduzido); (f) o handler global repassa o `code` de erros internos no campo `error` (ex.: `"SQLITE_ERROR"`, reproduzido em (c)); (g) `already_queued` responde 400, enquanto o padrão prevê 409 para conflito de estado.
- **Benefício:** UI consegue tratar erros corretamente; conformidade com ENGINEERING_STANDARDS §4.4/§7.
- **Módulos:** `projects/routes.ts`, `system/routes.ts`, `database/sqlite.ts`, `server.ts`.
- **Critérios de aceite:** (a) 404; (b) 400 com `{ error, message }`; (c) 400 ou fallback para ordenação padrão; (d) 400; (e) schema Zod e 400 sem corpo; (f) respostas 5xx sempre com `error: "internal_error"`; (g) 409 (ou decisão registrada de manter 400, ajustando o padrão).
- **Validação:** testes de rota para cada caso.

### SEC-002 — Endurecer a proteção da API local (Origin/CSRF e Host ausente)
- **Categoria:** SEC · **Prioridade:** P2 (passa a P0 antes de qualquer `HOST` diferente de loopback) · **Complexidade:** M
- **Descrição:** a única barreira é o bind em `127.0.0.1` + validação de `Host`. Uma página web aberta no navegador do usuário pode enviar requisições "simples" (sem preflight) ao loopback — por exemplo `multipart/form-data` para `POST /api/uploads` ou `POST` sem corpo para ações — com `Host: 127.0.0.1:3000`, que é aceito. Requisições sem `Host` também passam (`if (host && …)`). Revalidação 2026-12-20 com `app.inject`: `Host` vazio → 200 em `/api/health`; `POST /api/queue/pause` com `Origin: https://evil.example` → 200. **Exploração a partir de um navegador real não testada.**
- **Benefício:** impede que sites terceiros disparem uploads, processamento, cancelamentos ou exclusões em lote (`DELETE` exige preflight; os `POST` não necessariamente).
- **Dependências:** nenhuma; pré-requisito de qualquer exposição de rede ou SaaS (FEAT-005).
- **Módulos:** `server.ts`, `frontend/services/api.ts` (se adotar cabeçalho customizado).
- **Critérios de aceite:** requisições que alteram estado com `Origin` fora da lista de origens locais → 403; requisições sem `Host` → 403; a UI (porta 3000 e Vite 5173) continua funcionando.
- **Validação:** testes de rota com `Origin` hostil/ausente; teste manual com uma página HTML local de outra origem.

### SEC-003 — Fixar revisões dos modelos baixados
- **Categoria:** SEC · **Prioridade:** P2 · **Complexidade:** B
- **Descrição:** `snapshot_download` usa a revisão mais recente de `Systran/faster-whisper-*` e de `JustFrederik/nllb-200-distilled-600M-ct2-int8` (repositório de terceiro), sem hash/commit fixado.
- **Problema:** mudança ou comprometimento do repositório altera silenciosamente o modelo carregado (supply chain; A08 OWASP).
- **Módulos:** `workers/transcription/services/models.py`.
- **Critérios de aceite:** cada modelo tem `revision` (commit SHA) fixado no catálogo; download usa essa revisão; teste unitário confere que todos os itens do catálogo têm revisão.
- **Validação:** pytest + download real de um modelo.

### SEC-004 — Auditoria de dependências
- **Categoria:** SEC · **Prioridade:** P2 · **Complexidade:** B
- **Descrição:** não há `npm audit`/`pip-audit` nem processo de atualização. Não executado nesta investigação (envolve rede).
- **Critérios de aceite:** comando documentado e executado em CI (DEVOPS-001) ou manualmente antes de releases; vulnerabilidades altas/críticas triadas e registradas.
- **Dependências:** DEVOPS-001 (para automação).

### TEST-001 — Tornar o teste E2E reproduzível
- **Categoria:** TEST · **Prioridade:** P2 · **Complexidade:** M
- **Descrição:** a fixture `tests/fixtures/jfk.mp4` é ignorada pelo Git e a suite é **pulada silenciosamente** sem ela; os modelos vêm do `storage/models` do desenvolvedor; não há instruções de obtenção da fixture.
- **Benefício:** qualquer clone consegue validar o pipeline; "skipped" deixa de ser confundido com "passou".
- **Módulos:** `apps/backend/tests/integration/`, README, scripts.
- **Critérios de aceite:** procedimento documentado (ou script) para obter a fixture com checksum; execução sem fixture falha com mensagem clara quando `REQUIRE_E2E=1` (ou equivalente).
- **Validação:** clone limpo + procedimento documentado + suite verde.

### TEST-002 — Testes de rotas HTTP e do runner
- **Categoria:** TEST · **Prioridade:** P2 · **Complexidade:** M
- **Descrição:** não há testes de rota isolados (só o E2E pesado) nem do `QueueRunner` com worker simulado; frontend sem testes.
- **Benefício:** detectaria ENG-001, ENG-003, ENG-005 e SEC-001 sem modelos de IA.
- **Módulos:** `apps/backend/tests/`.
- **Critérios de aceite:** helper que monta o servidor com o mesmo wiring de `index.ts` sobre SQLite `:memory:` e diretórios temporários; testes cobrindo todas as rotas de `server.ts` com ao menos caso feliz + 1 erro.
- **Validação:** `npm test` verde sem ffmpeg/modelos.

### DEVOPS-001 — Integração contínua
- **Categoria:** DEVOPS · **Prioridade:** P2 · **Complexidade:** M
- **Descrição:** não existe `.github/workflows`. Nada impede que um commit quebre tipos ou testes.
- **Dependências:** TEST-002 (para valor real); TEST-001 apenas se o E2E for incluído.
- **Critérios de aceite:** workflow em PRs e `main` executando `npm ci`, `npm run typecheck`, `npm test`, pytest; status obrigatório para merge (proteção de branch).
- **Validação:** PR de teste mostrando o workflow verde e um vermelho proposital.

### ENG-008 — Timeouts e robustez de integrações
- **Categoria:** ENG · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** chamadas ao Ollama não têm timeout (só cancelamento manual); job `export` não tem nova tentativa; estado de download de modelos só em memória (perdido ao reiniciar; download não cancelável).
- **Critérios de aceite:** timeout configurável no Ollama com erro legível; comportamento documentado para os demais.
- **Módulos:** `translation/ollama.ts`, `queue/runner.ts`, `system/routes.ts`.

### ENG-006 — Alinhar `projects/routes.ts` às regras de camada
- **Categoria:** ENG · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** `open-folder` usa `spawn` diretamente (fora de `runProcess`); `regenerateSubtitleFiles` duplica lógica de `runner.writeSubtitleFiles` dentro do arquivo de rotas.
- **Critérios de aceite:** `child_process` importado só em `services/process.ts`; geração de SRT/VTT em uma única função de serviço reutilizada por rota e runner.
- **Dependências:** SEC-001 (mesmas funções).

### ENG-007 — Remover código morto e resíduos
- **Categoria:** ENG · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** interface `SegmentRepositoryBatch` sem uso; `export { cueTextForExport }` sem uso em `runner.ts`; diretório `storage/exports` criado e exibido, mas não usado desde a ADR 0005; `eslint-disable` sem ESLint; versão `0.1.0` duplicada em `config/env.ts`.
- **Critérios de aceite:** itens removidos ou justificados; versão lida de uma única fonte.
- **Dependências:** autorização para remover (regra de agentes).

### DEVOPS-003 — Lint e formatação automatizados
- **Categoria:** DEVOPS · **Prioridade:** P3 · **Complexidade:** M
- **Descrição:** sem ESLint/Prettier/Ruff. Estilo mantido manualmente.
- **Critérios de aceite:** configuração mínima que passa no código atual sem reformatação em massa (ou reformatação em commit isolado), script `npm run lint`, integrado ao CI.
- **Dependências:** DEVOPS-001 para obrigatoriedade.

### PERF-001 — Evitar disparo do worker por polling de diagnóstico
- **Categoria:** PERF · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** a tela Configurações chama `/api/system/info` a cada 10 s, e cada chamada inicia um processo Python (`system_info`) e o FFmpeg (`-version`).
- **Critérios de aceite:** no máximo uma execução do worker por abertura da tela (ou cache com TTL); medição antes/depois.

### PERF-002 — Avaliar worker residente
- **Categoria:** PERF · **Prioridade:** P4 · **Complexidade:** A
- **Descrição:** o modelo é recarregado a cada tarefa (~3–6 s para `small` em CPU, segundo a ADR 0001) e NLLB é carregado em processo separado. Relevante para lotes (Fase 4 do README).
- **Dependências:** nova ADR substituindo/complementando a ADR 0001; medições.
- **Critérios de aceite:** benchmark com N arquivos mostrando ganho; cancelamento e isolamento de memória preservados.

### DB-001 — Integridade de status no banco
- **Categoria:** DB · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** `status`, `type`, `review_status` não têm `CHECK`; `duplicate_of` não tem FK. Integridade depende só do código.
- **Critérios de aceite:** decisão registrada (adicionar `CHECK` em nova migration ou manter validação só em código, justificando).

### DB-002 — Backup e recuperação
- **Categoria:** DB · **Prioridade:** P3 · **Complexidade:** M
- **Descrição:** nenhum mecanismo de backup de `storage/` (banco + artefatos).
- **Critérios de aceite:** procedimento documentado e testado (backup e restauração) usando a API de backup do SQLite ou cópia com servidor parado.

### DOC-001 — Corrigir inconsistências do README
- **Categoria:** DOC · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** requisito "Python 3.10+" vs. ambiente/AGENTS.md em 3.14 (compatibilidade com 3.10 não verificada); tabela de ADRs sem a 0005; duas linhas soltas no final (`pkill …`, `./scripts/start.sh`); ausência de link para os documentos de governança; `AGENTS.md` não referencia os três documentos.
- **Critérios de aceite:** README e AGENTS.md coerentes com PROJECT_CONTEXT.

### LIC-001 — Provedor de tradução com licença comercial
- **Categoria:** LIC · **Prioridade:** P4 · **Complexidade:** A
- **Descrição:** NLLB-200 é CC-BY-NC 4.0 ([ADR 0003](docs/adr/0003-modelos-e-licenca.md)). Bloqueador de qualquer uso comercial/SaaS.
- **Critérios de aceite:** novo `TranslationProvider` com licença permissiva, avaliado em qualidade PT-BR contra o NLLB no fixture; ADR registrando a escolha.

### FEAT-001..005 — Itens de produto do README (Fases 3–5)
| ID | Item (README) | Prioridade | Situação |
|---|---|---|---|
| FEAT-001 | Faixa de legenda selecionável (soft-sub, MKV) | P4 | Planejada no README; sem critérios de aceite definidos |
| FEAT-002 | Processamento em lote avançado e controle de recursos (inclui o hoje inerte `pauseOnLowMemoryMb`) | P4 | Planejada; depende de ENG-004 e PERF-002 |
| FEAT-003 | Exportação em lote | P4 | Planejada |
| FEAT-004 | Glossário personalizado | P4 | Planejada |
| FEAT-005 | Preparação para SaaS | P4 | Planejada; bloqueada por SEC-002, LIC-001 e um item novo de autenticação/autorização e avaliação LGPD |

Esses itens são do planejamento de produto do README; precisam de critérios de aceite antes de serem aprovados.

## 4. Classificação de prioridades (resumo)

| Prioridade | Itens |
|---|---|
| P0 | Nenhum no uso atual (somente loopback). SEC-002 torna-se P0 se `HOST` for alterado |
| P1 | ENG-003, SEC-001, DEVOPS-002 (ENG-001 concluído) |
| P2 | ENG-004, ENG-005, SEC-002, SEC-003, SEC-004, TEST-001, TEST-002, DEVOPS-001 |
| P3 | ENG-006, ENG-007, ENG-008, DEVOPS-003, PERF-001, DB-001, DB-002, DOC-001 |
| P4 | PERF-002, LIC-001, FEAT-001..005 |

## 5. Roadmap por fases

| Fase | Objetivo | Itens | Saída da fase |
|---|---|---|---|
| 1 — Estabilização | Corrigir o que está quebrado e a higiene do repositório | ~~ENG-001~~ ✔, ENG-003, DEVOPS-002, DOC-001 | Todas as telas funcionam; repositório sem saídas de usuário |
| 2 — Segurança e confiabilidade | Fechar falhas de validação e endurecer a API local | SEC-001, ENG-005, SEC-002, SEC-003, ENG-008 | Entradas validadas por lista branca; ações protegidas contra origem externa |
| 3 — Qualidade e manutenção | Rede de segurança para mudanças | TEST-002, TEST-001, DEVOPS-001, SEC-004, DEVOPS-003, ENG-004, ENG-006, ENG-007, DB-001 | CI obrigatório verde; settings coerentes |
| 4 — Performance e escalabilidade | Preparar lotes maiores | PERF-001, PERF-002 | Medições registradas |
| 5 — Evolução funcional | Fases 3–5 do README | FEAT-001..004 | Conforme critérios a definir |
| 6 — Maturidade operacional | Pré-requisitos para uso além do pessoal | DB-002, LIC-001, FEAT-005 (+ autenticação, LGPD) | Decisão documentada sobre SaaS |

## 6. Dependências entre melhorias

```mermaid
flowchart LR
  TEST002[TEST-002] --> DEVOPS001[DEVOPS-001]
  TEST001[TEST-001] -. opcional .-> DEVOPS001
  DEVOPS001 --> SEC004[SEC-004 automatizado]
  DEVOPS001 --> DEVOPS003[DEVOPS-003 obrigatório]
  SEC001[SEC-001] --> ENG006[ENG-006]
  ENG004[ENG-004] --> FEAT002[FEAT-002]
  PERF002[PERF-002] --> FEAT002
  SEC002[SEC-002] --> FEAT005[FEAT-005]
  LIC001[LIC-001] --> FEAT005
```

- **Bloqueadoras:** SEC-002 e LIC-001 bloqueiam FEAT-005; TEST-002 dá valor a DEVOPS-001.
- **Independentes (podem ser feitas a qualquer momento):** ENG-003, DEVOPS-002, SEC-001, SEC-003, ENG-005, DOC-001, PERF-001.
- **Infraestrutura:** DEVOPS-001 depende de acesso ao GitHub Actions do repositório **[não verificado]**.
- **Ordem recomendada:** DEVOPS-002 → SEC-001 → ENG-003 → TEST-002 → DEVOPS-001 → ENG-005 → SEC-002 → demais.

## 7. Dívida técnica

| Item | Problema | Origem | Impacto | Risco de manutenção | Custo de postergar | Estratégia |
|---|---|---|---|---|---|---|
| TEST-002 | Sem testes de rota/runner isolados | MVP priorizou E2E real | Bugs de wiring passam (ENG-001) | Alto | Cresce a cada rota nova | Helper de servidor em memória |
| TEST-001 | E2E depende de arquivos locais não versionados | `.gitignore` de mídia | "skipped" mascarado como sucesso | Médio | Médio | Fixture com checksum/procedimento |
| DEVOPS-001 | Sem CI | Projeto pessoal | Regressões só detectadas manualmente | Alto | Alto | Workflow mínimo |
| DEVOPS-003 | Sem lint/format | — | Estilo divergente ao longo do tempo | Baixo | Baixo | Config mínima |
| ENG-004 | Settings inertes | Schema à frente da implementação | UX enganosa | Médio | Médio | Implementar ou ocultar |
| ENG-006 | Rotas com lógica de serviço e `spawn` direto | Crescimento incremental de `projects/routes.ts` (≈ 300 linhas) | Duplicação com `runner` | Médio | Médio | Extrair serviço |
| ENG-007 | Código morto, versão duplicada | Evolução da ADR 0005 | Confusão para novos devs/agentes | Baixo | Baixo | Remoção autorizada |
| PERF-001/002 | Worker efêmero por tarefa | ADR 0001 (decisão consciente) | Latência por job; carga do polling | Baixo | Cresce com lotes | Medir antes de mudar |
| DB-001 | Integridade só no código | Simplicidade | Valores inválidos possíveis via bugs | Baixo | Baixo | `CHECK` em migration nova |
| — | Tipos duplicados manualmente entre `database/types.ts` e `frontend/src/types.ts` | Workspaces sem pacote compartilhado | Divergência silenciosa de contrato | Médio | Médio | Registrar item se aparecer divergência; pacote compartilhado só com aprovação |

## 8. Melhorias concluídas

| ID | Título | Data de conclusão | Evidência de validação |
|---|---|---|---|
| ENG-001 | Corrigir rotas da fila que retornam 500 | 2026-12-20 | `queue/routes.ts` passou a acessar `ctx.queue` de forma preguiçosa. Novo `apps/backend/tests/queue-routes.test.ts` (2 testes, wiring idêntico a `src/index.ts`): falhava com 500 antes da correção e passa depois. `npm run typecheck` ✔; `npm test` 42/42 ✔. Verificação manual com servidor isolado (porta 3999, `STORAGE_DIR` temporário): `GET /api/queue` 200, pausar/retomar via API e pelo botão da tela `/fila` refletidos na UI. Versionado no commit `e9507c3`; revalidado em 2026-12-20 (`npm test` 42/42 ✔) |

Funcionalidades já existentes antes deste roadmap (Fases 1–2 e burn-in da Fase 3 do README) estão descritas no PROJECT_CONTEXT §3 e não são reregistradas aqui.

## 9. Itens descartados

| ID | Proposta | Motivo | Alternativa adotada | Impacto |
|---|---|---|---|---|
| — | Tornar transacional o "verificar job ativo → criar job" (`enqueue`) | Analisado e descartado nesta investigação: `activeForProject` e `create` são síncronos (better-sqlite3) e executam sem `await` entre si, logo não há intercalação possível em um único processo Node | Manter; reavaliar se houver mais de um processo escrevendo no banco | Nenhum |

## 10. Critérios de evolução

Indicadores medidos por comando reprodutível — sem metas numéricas artificiais.

| Dimensão | Indicador | Fonte / comando | Linha de base (2026-12-20) |
|---|---|---|---|
| Vulnerabilidades | Itens SEC abertos por prioridade; achados altos/críticos de auditoria | Este documento; `npm audit`, `pip-audit` | 4 SEC abertos; auditoria não executada |
| Dívida técnica | Itens abertos em §7 | Este documento | 10 |
| Testes | Testes passando; suites que rodam em clone limpo sem recursos locais | `npm test`, pytest, integração | 40 Vitest + 7 pytest verdes antes de ENG-001; 42 Vitest após (`e9507c3`); E2E depende de fixture local; 1 arquivo de teste de rota (`queue-routes.test.ts`); 0 testes de frontend |
| Confiabilidade | Rotas que retornam 5xx para entrada inválida/inexistente; bugs reproduzidos abertos | Testes de rota (TEST-002) | 3 rotas com 5xx reproduzido (ENG-005 a, c, e); ENG-001 resolvido |
| Performance | Tempo do pipeline completo no fixture `jfk.mp4` (modelo `small`, CPU) | `npm run test:integration` (duração) | Não medido nesta investigação |
| Manutenibilidade | Violações das regras de camada (§3.2 do ENGINEERING_STANDARDS) | `grep child_process`, revisão | 1 (`open-folder`) |
| Cobertura documental | Rotas no código ausentes da tabela do README; divergências DOC abertas | Revisão | README cobre todas as rotas; DOC-001 aberto |
| Estabilidade operacional | Execução com CI verde em `main` | GitHub Actions | CI inexistente |
