# TECHNICAL_ROADMAP — Subtitle Studio

> **Responde:** "O que precisa evoluir e quais melhorias foram aprovadas?"
> Referência de planejamento. Estado atual: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Regras: [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md).

---

## 1. Visão geral

**Objetivo.** Centralizar problemas, riscos, dívida técnica e melhorias do projeto, com prioridade, dependências e critérios de aceite verificáveis.

**Situação atual (2026-12-20).** A investigação inicial (commit `c2c0fd5`, revalidada sobre `e9507c3`) registrou 25 itens. Em 2026-12-20 o responsável pelo projeto aprovou "todos os ajustes necessários"; esse pedido foi interpretado como as Fases 1–3 (P1–P3). Itens P4 (estratégicos) não foram tocados. Resultado na branch `fix/ajustes-roadmap`:
- **Concluídos com evidência (§8):** ENG-001, ENG-003, ENG-004, ENG-005, ENG-006, ENG-007, ENG-008, SEC-001, SEC-002, SEC-003, SEC-004, TEST-001, TEST-002, DEVOPS-002, PERF-001, DB-002, DOC-001; e, na branch `chore/lint-e-dependencias`, SEC-005 e DEVOPS-003.
- **Concluído (2026-12-20):** DEVOPS-001 — CI verde e proteção da `main` ativa (§8).
- **Decidido sem implementação:** DB-001 (§9).
- **Concluídos na `develop`:** ENG-009 (inclui a correção de um defeito real: Esc no texto da legenda salvava em vez de cancelar) e ENG-010; depois TEST-003 (testes do frontend).
- **Concluídos na `develop` (preparação para serviço, 2026-12-20):** AUTH-001 (login por senha única + falha fechada), SEC-006 (cabeçalhos HTTP), LIC-001 (tradutor padrão com licença comercial), DEVOPS-005 (Docker Compose). FEAT-005 em andamento.
- **Abertos:** DEVOPS-004, AUTH-002, LGPD-001, P4 (PERF-002, FEAT-001..005).

**Validação (`fix/ajustes-roadmap`):** `npm run typecheck` ✔ · `npm test` 77/77 ✔ · pytest 9/9 ✔ · `REQUIRE_E2E=1 npm run test:integration` 3/3 ✔ (pipeline real) · `npm run build` ✔ · `pip-audit` sem achados · verificação manual da UI em servidor isolado · CI no GitHub ✔ (2 jobs, PR #2).
**Validação (`chore/lint-e-dependencias`):** typecheck ✔ · `npm run lint` 0 erros (25 avisos, ENG-009) · Ruff ✔ · `npm test` 79/79 ✔ · pytest 9/9 ✔ · E2E 3/3 ✔ · build ✔ · `npm audit` 0 vulnerabilidades.
**Validação (`develop`, ENG-009):** typecheck ✔ · `npm run lint` 0 erros e 0 avisos ✔ · Ruff ✔ · `npm test` 79/79 ✔ · pytest 9/9 ✔ · E2E 3/3 ✔ · build ✔ · `npm audit` 0 · verificação manual no editor e na importação (servidor isolado com cópia dos dados).
**Validação (`develop`, preparação para serviço):** typecheck ✔ · lint 0/0 ✔ · Ruff ✔ · `npm test` backend 101/101 e frontend 22/22 ✔ · pytest 9/9 ✔ · E2E 3/3 ✔ · build ✔ · `npm audit` 0 · `docker compose config` ✔ · verificação manual (login, senha errada, sessão mantida, aviso do Ollama, Sair, CSP sem violações no console, recusa de `HOST=0.0.0.0` sem senha). Build da imagem Docker iniciado e interrompido a pedido do responsável (não validado). Decisão de 2026-12-20: uso interno por uma pessoa, **sem login** (`APP_PASSWORD` vazio, `HOST=127.0.0.1`); confirmado em servidor isolado que a interface abre direto, sem tela de senha.
**Validação (`develop`, ENG-010):** typecheck ✔ · lint 0/0 ✔ · Ruff ✔ · `npm test` 81/81 ✔ · pytest 9/9 ✔ · E2E 3/3 ✔ · build ✔ · `npm audit` 0 · verificação manual (arraste limitado, tempo recusado com aviso, edição válida).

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
3. Conclusão → mover para §8 com evidência (commit/branch, comandos de teste e resultado). Alteração de código sozinha não conclui um item.
4. Ao concluir, atualizar PROJECT_CONTEXT (estado das funcionalidades) e remover a marcação "(lacuna: ID)" do ENGINEERING_STANDARDS.
5. Ideias sem análise não entram como item; podem ir para §9 se forem rejeitadas.
6. Não há datas-alvo: a ordem é dada pelas fases e dependências.

Categorias: `ENG` engenharia/funcional · `SEC` segurança · `DB` dados · `TEST` testes · `DEVOPS` operação/repositório · `PERF` desempenho · `DOC` documentação · `LIC` licenciamento · `FEAT` funcionalidade de produto.

## 2. Diagnóstico técnico atual

### Problemas comprovados (abertos)
| ID | Resumo | Como foi comprovado |
|---|---|---|
| DEVOPS-004 | Vídeos e legendas de teste continuam no histórico Git (commit `175cdbd`) | `git log --stat 175cdbd` |

### Riscos potenciais
- Outros processos locais do usuário podem chamar a API sem autenticação (aceito no modelo de ameaça atual; ver PROJECT_CONTEXT IMP-01).

### Dívida técnica
Duplicação manual de tipos entre backend e frontend e frontend sem testes automatizados — inventário em §7.

### Correção de registro (2026-12-20)
A revalidação anterior afirmou ter **reproduzido** com `app.inject` a aceitação de requisições sem `Host`. Isso estava errado: o `app.inject` preenche um `Host` padrão quando o cabeçalho vem vazio. O problema era real pela leitura do código (`if (host && …)`). A correção (SEC-002) foi validada com socket TCP real (HTTP/1.0 sem `Host` e HTTP/1.1 com `Host` vazio → 403).

## 3. Registro de melhorias (abertas)

### DEVOPS-004 — Remover mídia de teste do histórico Git
- **Categoria:** DEVOPS · **Prioridade:** P3 · **Complexidade:** B
- **Descrição:** os 3 projetos de teste (`Meus Projetos/jfk*`, incluindo MP4) foram desversionados e a pasta entrou no `.gitignore` (DEVOPS-002), mas continuam no histórico a partir de `175cdbd`. O conteúdo é a amostra pública da JFK (não é dado pessoal), então o impacto é tamanho do repositório, não privacidade.
- **Ação:** reescrever o histórico (`git filter-repo`) e forçar push. É destrutivo e afeta clones existentes: exige autorização explícita.
- **Status:** Recomendada.

### AUTH-002 — Contas individuais e isolamento entre clientes
- **Problema:** a senha é única; todos com acesso veem e alteram todos os projetos. Não há papéis, auditoria por usuário nem separação por cliente.
- **Ação:** tabela de usuários (hash Argon2/scrypt), sessões revogáveis, `owner_id` em projetos e checagem por recurso em todas as rotas; convite/recuperação de senha.
- **Aceite:** testes de rota provam que um usuário não lê nem altera projeto de outro (404/403).
- **Status:** Recomendada antes de atender clientes distintos. P2 no cenário de serviço.

### LGPD-001 — Privacidade e retenção
- **Problema:** mídia e transcrições ficam guardadas por tempo indeterminado; não há termos, política de privacidade nem exclusão programada.
- **Ação:** política de retenção configurável (apagar mídia após N dias), exclusão completa por projeto/usuário (já existe por projeto), termos e política, registro de operações de tratamento.
- **Status:** Recomendada antes de oferecer como serviço.

### Itens estratégicos (P4) — inalterados
| ID | Item | Situação |
|---|---|---|
| PERF-002 | Worker residente (modelo recarregado a cada tarefa, ~3–6 s para `small` em CPU — ADR 0001) | Recomendada; exige nova ADR e benchmark com N arquivos |
| FEAT-001 | Faixa de legenda selecionável (soft-sub, MKV) | Planejada no README; sem critérios de aceite |
| FEAT-002 | Lote avançado e controle de recursos | Planejada; o limite de memória já existe (ENG-004); depende de PERF-002 |
| FEAT-003 | Exportação em lote | Planejada |
| FEAT-004 | Glossário personalizado | Planejada |
| FEAT-005 | Preparação para SaaS | Em andamento: AUTH-001, SEC-006, LIC-001 e DEVOPS-005 concluídos; faltam AUTH-002, LGPD-001, HTTPS na implantação real e o build da imagem validado |

## 4. Classificação de prioridades (itens abertos)

| Prioridade | Itens |
|---|---|
| P0 | Nenhum no uso atual (somente loopback) |
| P1 | Nenhum |
| P2 | AUTH-002 e LGPD-001, se for oferecer como serviço |
| P3 | DEVOPS-004 |
| P4 | PERF-002, FEAT-001..005 |

## 5. Roadmap por fases

| Fase | Objetivo | Itens | Situação |
|---|---|---|---|
| 1 — Estabilização | Corrigir o que está quebrado e a higiene do repositório | ENG-001, ENG-003, DEVOPS-002, DOC-001 | ✔ Concluída (DEVOPS-004 é o resíduo opcional) |
| 2 — Segurança e confiabilidade | Validação por lista branca, API local endurecida | SEC-001, ENG-005, SEC-002, SEC-003, ENG-008 | ✔ Concluída |
| 3 — Qualidade e manutenção | Rede de segurança para mudanças | TEST-001, TEST-002, SEC-004, ENG-004, ENG-006, ENG-007, PERF-001, DB-002, DB-001 (decisão) | ✔ Concluída (SEC-005 e DEVOPS-003 também) · DEVOPS-001 em andamento · ENG-009 e ENG-010 concluídos |
| 4 — Performance e escalabilidade | Preparar lotes maiores | PERF-002 | Não iniciada |
| 5 — Evolução funcional | Fases 3–5 do README | FEAT-001..004 | Não iniciada |
| 6 — Maturidade operacional | Pré-requisitos para uso além do pessoal | LIC-001, AUTH-001, SEC-006, DEVOPS-005 ✔ · AUTH-002, LGPD-001, FEAT-005 | Em andamento |

## 6. Dependências entre melhorias

```mermaid
flowchart LR
  PERF002[PERF-002] --> FEAT002[FEAT-002]
  LIC001[LIC-001 ✔] --> FEAT005[FEAT-005]
  AUTH001[AUTH-001 ✔] --> AUTH002[AUTH-002]
  AUTH002 --> FEAT005
  LGPD001[LGPD-001] --> FEAT005
```

- **Bloqueadoras:** AUTH-002 e LGPD-001 bloqueiam FEAT-005 (oferta a clientes distintos).
- **Independentes:** DEVOPS-004.
- **Ordem recomendada:** DEVOPS-004 (se autorizada) → AUTH-002/LGPD-001 (se virar serviço) → P4.

## 7. Dívida técnica

| Item | Problema | Origem | Impacto | Risco de manutenção | Custo de postergar | Estratégia |
|---|---|---|---|---|---|---|
| — | Tipos duplicados à mão entre `database/types.ts` e `frontend/src/types.ts` | Workspaces sem pacote compartilhado | Divergência silenciosa de contrato | Médio | Médio | Registrar item se aparecer divergência; pacote compartilhado só com aprovação |
| — | Páginas do frontend sem teste automatizado (componentes do editor já cobertos, TEST-003) | MVP | Regressões em fluxos de página (importação, fila, configurações) só aparecem em verificação manual | Baixo | Baixo | Acrescentar testes de página quando houver mudança relevante (mock de `api`) |
| PERF-002 | Worker efêmero por tarefa | ADR 0001 (decisão consciente) | Latência por job | Baixo | Cresce com lotes | Medir antes de mudar |

## 8. Melhorias concluídas

Todos aprovados em 2026-12-20 pelo responsável do projeto e concluídos na mesma data. Evidência comum: suíte da §1 executada na branch `fix/ajustes-roadmap`. ENG-001 está no commit `e9507c3`.

| ID | Título | O que mudou | Evidência específica |
|---|---|---|---|
| ENG-001 | Rotas da fila retornavam 500 | `queue/routes.ts` acessa `ctx.queue` de forma preguiçosa | `queue-routes.test.ts` falhava antes e passa depois; tela Fila verificada manualmente (commit `e9507c3`) |
| ENG-003 | Rejeição não tratada ao excluir projeto em processamento | `catch` de `execute`/`executeExport` encerra se o projeto não existe mais; `.catch` no disparo `void` | `queue-runner.test.ts`: 3 testes **falham sem a correção** (reproduzido) e passam com ela |
| DEVOPS-002 | Saídas versionadas e E2E escrevendo no repositório | `Meus Projetos/` no `.gitignore` e desversionado (arquivos mantidos no disco); E2E usa `OUTPUT_DIR` temporário e remove os temporários | E2E real rodado: nenhuma pasta nova em `Meus Projetos/`, nenhum `ss-it-*` restante em `/tmp` |
| SEC-001 | Idioma livre usado em nome de arquivo | `utils/languages.ts` (regex `^[a-z]{2,3}(-[A-Z]{2})?$`) na entrada (process, settings) e `fileLanguage()` (`und`) ao gravar; gravação única em `export/subtitle-files.ts` com `safeJoin` | `routes.test.ts`: `../../../x`, `auto`, `PT`, `pt_BR` → 400; idioma inválido já persistido vira `und`; `translation-and-files.test.ts`: nome `../fora` → "Caminho inválido" |
| ENG-005 | Contrato de erros | 404 para segmento inexistente; 400 para tempo invertido; `sort`/`limit`/`offset` com fallback; `/api/models/download` com Zod; 409 (`conflict()`) para `already_queued`/`not_running`; 5xx sempre `internal_error` | `routes.test.ts` cobre cada caso |
| SEC-002 | API local sem checagem de Origin / Host ausente aceito | Hook recusa `Host` ausente/vazio e, em métodos que alteram estado, `Origin` fora de `ALLOWED_HOSTS` (inclusive `null`) | `routes.test.ts` (socket real para `Host`; `Origin` hostil/`null` → 403; `http://localhost:5173` e ausência → 200); UI no navegador pausou a fila e salvou configurações em servidor isolado |
| SEC-003 | Modelos sem revisão fixada | `repo` + `revision` (SHA) por modelo em `services/models.py`; `snapshot_download(revision=…)` | pytest confere SHA de 40 hex em todo o catálogo; download real do `tiny` com revisão fixada |
| ENG-008 | Ollama sem timeout | `OLLAMA_TIMEOUT_MS` (padrão 180 s) + `AbortSignal.any`; mensagens para timeout e conexão recusada; cancelamento segue `AbortError` | `translation-and-files.test.ts` com servidor HTTP local que não responde |
| ENG-004 | Configurações sem efeito | Idiomas padrão aplicados no upload e na tela Novo projeto; `condition_on_previous_text` enviado ao worker; `pauseOnLowMemoryMb` retém novos jobs (`lowMemory` em `/api/queue`, aviso na tela Fila); os dois últimos ganharam campos em Configurações | `routes.test.ts` (upload com ffprobe simulado), `queue-runner.test.ts` (worker simulado; memória) |
| ENG-006 | Rotas com `spawn` e lógica duplicada | `launchDetached` em `services/process.ts`; SRT/VTT por `writeProjectSubtitles` (o runner e a rota usavam regras diferentes: a rota não regravava o `.vtt` original) | `grep child_process` só em `services/process.ts` |
| ENG-007 | Código morto | Removidos `SegmentRepositoryBatch`/`SegmentBatchResult`, `export { cueTextForExport }` do runner, `eslint-disable` órfão e `storage/exports` (pasta, `.gitkeep`, caminho em `/api/system/info`); versão lida do `package.json` da raiz | Typecheck + testes; `health` devolve a versão do `package.json` (teste) |
| PERF-001 | Worker disparado pelo polling do diagnóstico | Cache de 60 s em `/api/system/info`; chamadas simultâneas compartilham uma execução; `?refresh=1` força | `routes.test.ts`: 3 chamadas → 1 execução do worker; `refresh=1` → 2 |
| TEST-001 | E2E não reproduzível | `scripts/fixtures.sh` (`npm run fixtures`): baixa `jfk.flac` do openai/whisper, confere SHA-256 e gera `jfk.mp4`; `REQUIRE_E2E=1` faz a falta da fixture falhar | Script testado em diretório limpo (MP4 de 11 s) e com arquivo adulterado (sai com erro); E2E sem fixture + `REQUIRE_E2E=1` → falha explícita. O download do `jfk.flac` pelo script **não foi exercitado** (a fixture já existia); o checksum é o do arquivo usado no desenvolvimento |
| TEST-002 | Sem testes de rota/runner isolados | `tests/helpers/app.ts` (mesmo wiring de `index.ts`); `routes.test.ts` cobre todas as rotas de `server.ts` (caso feliz + erro) | `npm test` 77/77 sem FFmpeg nem modelos |
| SEC-004 | Sem auditoria de dependências | `npm audit fix` (Vite 8.3.5→8.4.4 crítica; React Router 7.18.4→7.18.8 alta; `semver`); `filelock>=4.3.0` (30 CVEs) em `requirements.txt` e no venv; auditorias no CI | `npm audit`: 6 → 2 moderadas (SEC-005); `pip-audit`: nenhuma vulnerabilidade conhecida; typecheck, testes, build e pytest após as atualizações |
| DB-002 | Sem backup | `scripts/backup.sh` (`npm run backup`): banco pela API de backup do SQLite + `storage/projects/`; restauração documentada no README | Backup de storage temporário: `integrity_check = ok`, `user_version` e dados preservados; recusa destino existente. Restauração completa **não exercitada** |
| SEC-005 | 2 moderadas em `glob`/`minimatch` | `@fastify/static` 10.1.7 → 11.0.0 (traz `glob` 14.0.9 / `minimatch` 11). Única quebra da v11: `dotfiles` passa a `'ignore'`; o projeto não serve arquivos com ponto | `npm audit`: 0 vulnerabilidades; teste novo de estáticos, fallback SPA e `/.env` não entregue; E2E 3/3 (branch `chore/lint-e-dependencias`) |
| DEVOPS-003 | Sem lint | Oxlint (`.oxlintrc.json`; ESLint descartado porque o typescript-eslint não suporta TS 7) e Ruff (`ruff.toml`, regras explícitas); `npm run lint` / `lint:worker`; etapas no CI. Erros corrigidos: imports e variáveis mortas, escapes inúteis, expressões soltas, `zip(strict=True)` no NLLB, `cause` nos erros do Ollama. 2 regras React rebaixadas (ENG-009) | `npm run lint` 0 erros; Ruff ✔; typecheck, 79 testes, pytest, build e E2E após as correções |
| ENG-009 | 25 avisos de lint (hooks React) | `TextCell`/`TimeInput` com rascunho derivado (sem `setState` em efeito) e **Esc que de fato cancela** (antes salvava: `blur()` disparava o `onBlur` com o texto editado); prévia do arraste da `Timeline` em estado; `usePoll` atualiza a ref em `useLayoutEffect`; `media` estável no player; lista vazia estável no editor; padrões da importação derivados das configurações; `addEventListener` no upload e na leitura de metadados. Regras `react/*` de volta a erro; 3 regras de estilo desligadas com motivo (padrões §4.8) | Defeito do Esc **reproduzido** no build anterior (PATCH com o texto editado) e **corrigido** no novo (sem PATCH). Verificado manualmente: salvar ao sair do campo, tempo com Enter e com Esc, arraste na linha do tempo (PATCH com duração mantida), importação (21 idiomas, padrões, escolha mantida, metadados), console sem erros. `npm run lint`: 0 erros e 0 avisos |
| ENG-010 | Sobreposição ao mover legenda | O editor mostrava um tempo e a exportação (`fixTiming`) cortava outro em silêncio; tempo digitado podia tirar a lista de ordem. Agora: `PATCH /api/segments/:id` recusa sobreposição **nova** (400 `timing_overlap`; as que já existem, como após "Duplicar", continuam ajustáveis) e renumera por tempo se a ordem mudar; o arraste da linha do tempo para nos vizinhos; o editor mostra o erro em aviso fixo e não exibe mais "Salvo" quando a gravação falha (outro defeito encontrado) | 2 testes de rota (falhavam antes da correção); verificação manual: arraste parou em 7160–8060 junto da vizinha (8060), fim 7,5 s recusado com aviso e valor mantido, fim 7,1 s salvo com "Salvo", aviso some em 6 s, console sem erros |
| TEST-003 | Frontend sem testes automatizados (o defeito do Esc passou despercebido) | Vitest 5 + jsdom 31 + Testing Library (React 16, user-event 14), todas MIT, só em `devDependencies`; `apps/frontend/vitest.config.ts` reaproveita o Vite; 12 testes de `SegmentList` (salvar ao sair, Esc, tempo com Enter/Esc/inválido) e `Timeline` (limites do arraste, sobreposição pré-existente); `npm test` e o lint cobrem o frontend | Rodados contra as versões antigas dos componentes: **reprovam os 4 casos dos defeitos** (Esc do ENG-009 e 3 limites do ENG-010) e passam com o código atual; `npm audit` 0 |
| DEVOPS-001 | Sem integração contínua | `.github/workflows/ci.yml` (PRs e push em `main`/`develop`): typecheck, lint, testes, build, `npm audit`, Ruff, pytest, `pip-audit`; actions fixadas por SHA. **Proteção da `main`** (2026-12-20, a pedido do responsável): os 2 checks obrigatórios para qualquer atualização, valendo também para administradores; histórico linear; force-push e exclusão bloqueados; sem exigir PR, para manter o fluxo `develop` → fast-forward da `main` (o commit precisa ter passado no CI da `develop` antes) | Runs verdes em PR, `develop` e `main`; `GET /branches/main/protection` confirma a configuração. Rejeição de force-push **não testada ao vivo** (o teste reescreveria a `main` se falhasse) |
| AUTH-001 | API sem autenticação | Login por senha única (`APP_PASSWORD`), cookie HMAC `HttpOnly`/`SameSite=Strict`, segredo gerado com permissão 600, limite de 5 tentativas/15 min por IP, hook global com lista `PUBLIC_API`; `assertSafeBinding` impede `HOST` de rede sem senha; tela de login, volta ao login em qualquer 401 e botão Sair (ADR 0006) | `auth.test.ts` (15) e `auth-gate.test.tsx` (5); manual: login, senha errada, cookie mantido entre páginas, Sair → 401; `HOST=0.0.0.0` sem senha não inicia |
| SEC-006 | Sem cabeçalhos de segurança HTTP | `SECURITY_HEADERS` em `onSend`: CSP `'self'`, `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `no-referrer`, COOP, `Permissions-Policy` | Teste de rota; build real carregado sem violações de CSP no console |
| LIC-001 | Padrões de tradução não comerciais | Padrão passa a Ollama + `qwen2.5:7b` (Apache 2.0; o `qwen2.5:3b` anterior era "Qwen Research License"); NLLB rotulado "só uso não comercial" e bloqueável (`ALLOW_NONCOMMERCIAL_MODELS=false`) em configurações, processamento, runner e download; `GET /api/translation/status` + aviso na interface; o runner não cai mais no NLLB em silêncio para provedor desconhecido (`none`) | `translation-policy.test.ts` (5), `translator-notice.test.tsx` (5); E2E fixa o NLLB explicitamente; licenças conferidas na API do Hugging Face |
| DEVOPS-005 | Sem empacotamento para implantação | `Dockerfile` multi-stage (Node 22 + Python 3.14 trixie, FFmpeg/libass, fontes dos estilos), usuário sem root, `HEALTHCHECK`; `compose.yaml` com porta só em loopback, `APP_PASSWORD` obrigatória, `cap_drop: ALL`, `no-new-privileges`, perfil `ollama`; `.dockerignore` exclui `.env`, dados e modelos | `docker compose config` ✔ (e falha sem `APP_PASSWORD`); tags e pacotes Debian conferidos; **build da imagem não executado** |
| ENG-011 | Reprocessar repetia o tradutor que falhou; Ollama frágil | Concluído em 2026-12-31. O runner usa o provedor do pedido ou o das configurações (não o gravado no projeto); Ollama em streaming com timeout por inatividade (o `fetch` do Node cortava em 300 s), linha omitida pedida de novo e sinalizada em vez de passar por traduzida, sem associação por posição, mensagem com `ollama pull` para modelo ausente | `queue-runner.test.ts` e `translation-and-files.test.ts` com Ollama simulado; `qwen2.5:7b` real verificado em 15 legendas |
| FEAT-006 | Prévia desalinhada e vídeos prontos difíceis de achar | Concluído em 2026-12-31. A prévia centraliza a legenda e segue o tamanho escolhido (antes o CSS travava a fonte); botões A−/A+, cores e fundo preto; na exportação, fonte grande quebra dentro da tela e o fundo não duplica a sombra; página "Vídeos legendados" com download (`GET /api/videos`, `GET /api/projects/:id/video`) | `subtitle-style.test.tsx`, `ass.test.ts`, `routes.test.ts`; quadros renderizados e tela conferidos |
| DOC-001 | README inconsistente | ADR 0005 na tabela; linhas soltas removidas; Python 3.10+ com ressalva "testado em 3.14"; seções de testes, CI, backup e documentação técnica; `AGENTS.md` aponta para os três documentos; `.env.example` com `OLLAMA_TIMEOUT_MS` | Revisão |

## 9. Itens descartados

| ID | Proposta | Motivo | Alternativa adotada | Impacto |
|---|---|---|---|---|
| — | Tornar transacional o "verificar job ativo → criar job" (`enqueue`) | `activeForProject` e `create` são síncronos (better-sqlite3), sem `await` entre si: não há intercalação possível num único processo Node | Manter; reavaliar se houver mais de um processo escrevendo no banco | Nenhum |
| DB-001 | `CHECK` em `status`/`type`/`review_status` e FK em `duplicate_of` | SQLite não adiciona `CHECK` a tabelas existentes sem reconstruí-las (migration de cópia, arriscada para pouco ganho em uso local). `duplicate_of` aponta para projetos que podem ser excluídos de propósito | Validação no código (tipos `as const` + Zod nas entradas), coberta por testes; `CHECK` permitido em tabelas novas (padrões §6) | Valores inválidos só entram por bug no código |

## 10. Critérios de evolução

Indicadores medidos por comando reprodutível — sem metas numéricas artificiais.

| Dimensão | Indicador | Fonte / comando | Linha de base inicial | Atual (2026-12-20) |
|---|---|---|---|---|
| Vulnerabilidades | Itens SEC abertos; achados de auditoria | Este documento; `npm audit`, `pip-audit` | 4 SEC abertos; auditoria não executada | 0 SEC abertos; npm: 0; pip: 0 |
| Dívida técnica | Itens abertos em §7; achados de lint | Este documento; `npm run lint` | 10; lint inexistente | 3; 0 erros, 0 avisos |
| Testes | Testes passando; suítes que rodam em clone limpo sem recursos locais | `npm test`, pytest, integração | 40 Vitest + 7 pytest; 0 testes de rota isolados | 81 Vitest (todas as rotas + estáticos) + 9 pytest; E2E 3/3 com fixture reproduzível; 12 testes de componentes do frontend |
| Confiabilidade | Rotas com 5xx para entrada inválida/inexistente | `routes.test.ts` | 4 (ENG-001 + 3 em ENG-005) | 0 conhecidas |
| Performance | Tempo do pipeline completo no fixture `jfk.mp4` (modelo `small`, CPU) | `REQUIRE_E2E=1 npm run test:integration` | Não medido | ~15,6 s para a suíte E2E (máquina do desenvolvedor) |
| Manutenibilidade | Violações das regras de camada | `grep child_process`, revisão | 1 | 0 |
| Cobertura documental | Rotas ausentes do README; divergências DOC abertas | Revisão | DOC-001 aberto | 0 |
| Estabilidade operacional | CI verde em PR/`develop`/`main` | GitHub Actions | Inexistente | Verde nos PRs; `main` sem proteção |
