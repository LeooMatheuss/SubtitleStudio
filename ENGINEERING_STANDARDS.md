# ENGINEERING_STANDARDS — Subtitle Studio

> **Responde:** "Como devemos desenvolver e manter este software?"
> Referência normativa. Como o sistema funciona hoje: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Problemas, prioridades e melhorias: [TECHNICAL_ROADMAP.md](TECHNICAL_ROADMAP.md).

Convenção de linguagem normativa: **DEVE / NÃO DEVE** = obrigatório; **DEVERIA** = esperado, exceção justificada no PR; **PODE** = opcional.
Quando uma regra descreve algo que o código ainda não cumpre, isso é indicado com **(lacuna: ID)** apontando para o item do roadmap.

---

## 1. Introdução

**Objetivo.** Definir as regras de engenharia do Subtitle Studio: um monólito local (Fastify + React) que orquestra um worker Python de IA e o FFmpeg.

**Escopo.** Todo o código em `apps/backend`, `apps/frontend`, `workers/transcription`, `scripts/` e a documentação em `docs/` e na raiz.

**Público.** Desenvolvedores humanos e agentes de IA que implementam, corrigem, revisam ou evoluem o projeto.

**Aplicabilidade.** Obrigatório para qualquer alteração versionada. Exceções exigem justificativa registrada no PR/commit e, se forem permanentes, atualização deste documento.

**Relação entre documentos.** Este documento é normativo e não descreve o estado atual em detalhe (isso é o PROJECT_CONTEXT). Não registra problemas (isso é o TECHNICAL_ROADMAP). Em conflito entre documentação e código, o **código é a evidência**: investigue e corrija o documento ou registre o problema.

**Princípios fundamentais.**
1. **Privacidade local primeiro:** nenhuma mídia, transcrição ou tradução sai da máquina, salvo ação explícita do usuário (ex.: provedor externo que venha a ser aprovado).
2. **Segurança por padrão:** loopback, validação de toda entrada, processos sem shell, caminhos confinados.
3. **Pipeline retomável:** cada etapa é idempotente e reconstruível a partir de artefatos.
4. **Simplicidade proporcional:** o produto é de uso pessoal; não introduza infraestrutura de SaaS antes de necessidade aprovada.
5. **Evidência antes de afirmação:** nada é "concluído" sem teste ou validação reproduzível.

## 2. Princípios de desenvolvimento

| Princípio | Aplicação concreta neste repositório |
|---|---|
| Simplicidade (KISS) | Prefira funções puras e módulos pequenos (ex.: `subtitles/*.ts` com 14–144 linhas). Não crie abstrações para um único uso |
| Legibilidade | Nomes descritivos; uma responsabilidade por função; comentários explicam *por quê* (ex.: comentário de atomicidade em `export/output.ts`) |
| Manutenibilidade | Lógica de domínio fora das rotas. Rotas validam, delegam e respondem |
| Modularidade / alta coesão | Um diretório por capacidade em `modules/` (`uploads`, `projects`, `queue`, `subtitles`, `translation`, `transcription`, `media`, `export`, `settings`, `system`) |
| Baixo acoplamento | Rotas e runner dependem de **interfaces** (`ProjectRepository`, `TranslationProvider`), não de implementações |
| DRY com critério | Reutilize `runProcess`, `safeJoin`, `AppError`, `fixTiming`, `toSrt/toVtt`. Duplicação pequena e local é aceitável se a abstração for prematura |
| YAGNI | Não implemente fases futuras (SaaS, multiusuário) sem item aprovado no roadmap |
| SOLID | Aplicar principalmente Inversão de Dependência (repositórios, provedores) e Responsabilidade Única. Não forçar classes onde funções bastam |
| Extensibilidade | Pontos de extensão oficiais: `TranslationProvider`, `createDatabase`, tarefas do worker (`main.py` → `run`), tipos de job (`JobType`) |
| Compatibilidade | Migrations só avançam; contrato do worker e da API REST não quebram sem atualização coordenada dos dois lados |
| Evolução incremental | Mudanças pequenas, testadas e revisáveis; nada de reescritas amplas sem item aprovado |

## 3. Padrões de arquitetura

### 3.1 Arquitetura adotada
Monólito modular local + worker de IA efêmero + FFmpeg como subprocesso (ver [PROJECT_CONTEXT §5](PROJECT_CONTEXT.md#5-arquitetura-do-sistema)). Essa arquitetura **DEVE** ser preservada; mudanças estruturais exigem ADR nova em `docs/adr/` e aprovação.

### 3.2 Camadas e regras de dependência (backend)

```
routes  ──▶ queue (runner) ──▶ domain (subtitles, export/ass, translation providers)
   │             │                      │
   │             ├──▶ integration (transcription/client, media/*, services/process)
   └─────────────┴──▶ database (interfaces em types.ts; implementação em sqlite.ts)
utils/ e config/ podem ser usados por todas as camadas.
```

- Rotas **NÃO DEVEM** conter SQL, chamadas a `spawn` ou algoritmos de legenda. Gravação de SRT/VTT internos é feita só por `export/subtitle-files.ts#writeProjectSubtitles` (usada por rotas e runner).
- Domínio (`modules/subtitles/*`, `export/ass.ts`) **DEVE** ser puro: sem I/O, sem acesso a banco, testável em memória.
- Somente `database/sqlite.ts` e `database/db.ts` **PODEM** conter SQL.
- Processos externos **DEVEM** ser executados por `services/process.ts`: `runProcess` (spawn sem shell, argumentos em array, SIGKILL no abort) ou `launchDetached` (programas que não aguardamos, como `xdg-open`).
- O frontend **DEVE** falar com o backend somente via `apps/frontend/src/services/api.ts`.
- O worker Python **NÃO DEVE** acessar o banco nem a rede, exceto `download_model` (Hugging Face).

### 3.3 Comunicação interna
- Backend ↔ worker: uma requisição JSON por stdin; eventos JSON Lines `progress | result | error` no stdout; logs em stderr ([ADR 0001](docs/adr/0001-worker-python-subprocess.md)). Nova tarefa = novo `if task == ...` em `main.py` + método em `WorkerClient` + teste.
- Backend ↔ UI: REST JSON sob `/api`; atualização por polling (`usePoll`). Introduzir SSE/WebSocket exige item aprovado.

### 3.4 Estado
- Estado durável: SQLite + artefatos em `storage/projects/<id>/` + `OUTPUT_DIR`.
- Estado em memória **permitido** apenas para dados reconstruíveis (fila em execução `running`, progresso de downloads). Qualquer novo estado em memória **DEVE** ser recuperável após reinício ou explicitamente descartável.
- `AppContext` é o único contêiner de dependências. Campos atribuídos após `buildServer` (`queue`) **DEVEM** ser acessados de forma preguiçosa (`() => ctx.queue`); a regressão é coberta por `apps/backend/tests/queue-routes.test.ts`.

### 3.5 Integrações externas e falhas
- Toda chamada a processo externo **DEVE** aceitar `AbortSignal` quando fizer parte de um job.
- Falha de um projeto **NÃO DEVE** derrubar a fila nem o processo; código assíncrono disparado com `void` **DEVE** ter `catch` que não possa lançar novamente. Blocos `catch` que atualizam o banco **DEVEM** tolerar a exclusão concorrente do projeto (padrão em `QueueRunner.execute`; regressão em `tests/queue-runner.test.ts`).
- Escrita de entregáveis **DEVE** ser atômica (temporário + `rename`), como em `saveProjectOutput`.
- Novos provedores de tradução **DEVEM** implementar `TranslationProvider` e preservar timestamps.

### 3.6 O que é proibido sem aprovação explícita
Trocar framework (Fastify, React, Vite, Tailwind), banco (SQLite) ou runtime de IA (CTranslate2); adicionar ORM, fila externa, cache externo, contêiner, serviço de nuvem, telemetria; mudar o protocolo do worker; expor o servidor fora de loopback; alterar o formato de saída em `Meus Projetos/`.

## 4. Padrões de código

### 4.1 TypeScript (backend e frontend)
- `strict: true` e `noUncheckedIndexedAccess: true` **DEVEM** permanecer ativos. `npm run typecheck` **DEVE** passar sem erros.
- Backend é ESM (`"type": "module"`, `NodeNext`): imports relativos **DEVEM** terminar em `.js`.
- `any` **NÃO DEVE** ser usado fora dos mapeadores de linha em `database/sqlite.ts`. Prefira `unknown` + validação.
- Asserção não nula (`!`) só quando a invariante está provada na linha anterior.
- Nomenclatura: arquivos `camelCase.ts` em minúsculas no backend (`runner.ts`, `ffprobe.ts`); componentes React `PascalCase.tsx`; funções/variáveis `camelCase`; tipos/interfaces/classes `PascalCase`; constantes de módulo `UPPER_SNAKE_CASE` (`MAX_ATTEMPTS`, `CHUNK_CAP`).
- Rotas são registradas em `register<Nome>Routes(app, ctx)` dentro de `modules/<nome>/routes.ts`.
- Funções de domínio retornam novos arrays/objetos (como `opSplit`) em vez de mutar a entrada, exceto quando o contrato documenta a mutação (ex.: `TranslationProvider.translateCues` preenche `translatedText`).

### 4.2 Python (worker)
- Arquivos começam com `from __future__ import annotations`; anotações de tipo em funções públicas.
- Erros esperados **DEVEM** ser `WorkerError(code, message)` com `code` em `snake_case` e mensagem em PT-BR para o usuário.
- Imports pesados (faster_whisper, ctranslate2, huggingface_hub) **DEVEM** ser locais à função da tarefa para manter `system_info`/`list_models` rápidos.
- stdout é reservado ao protocolo; diagnóstico **DEVE** usar `log()` (stderr).
- Dependências fixadas com `==` em `requirements.txt`; `av` **DEVE** permanecer em 18.x ([ADR 0003](docs/adr/0003-modelos-e-licenca.md)).

### 4.3 Comentários e documentação de código
- Comentários e mensagens técnicas: PT-BR ou inglês, mantendo o idioma predominante do arquivo. Textos exibidos ao usuário: **sempre PT-BR**.
- Funções exportadas não triviais **DEVERIAM** ter JSDoc/docstring de uma linha explicando o contrato (padrão já usado em `layout.ts`, `output.ts`).
- Não comente o óbvio; não deixe código comentado.

### 4.4 Erros
- Backend: lance `AppError(status, code, message)` (ou `badRequest`/`notFound`). `code` em `snake_case` estável; `message` em PT-BR, sem caminhos internos ou stack.
- O handler global em `server.ts` é o único lugar que formata erros HTTP. Erros ≥ 500 são logados e retornam mensagem genérica **e código genérico** (`internal_error`), sem repassar códigos de bibliotecas.
- Rotas **NÃO DEVEM** responder erro com HTTP 2xx.
- Recurso inexistente **DEVE** resultar em 404, não 500. Conflito de estado (ex.: job já ativo) **DEVE** usar `conflict()` → 409.

### 4.5 Validação de entrada
- Todo `body`, `query` e `params` **DEVE** ser validado com Zod antes do uso; ids com `assertValidId`.
- Strings que se tornam parte de nome de arquivo, argumento de processo ou SQL dinâmico **DEVEM** ser validadas por enum ou regex de lista branca (ex.: idiomas via `utils/languages.ts` — `languageCodeSchema`/`sourceLanguageSchema` na entrada e `fileLanguage()` ao compor nomes de arquivo; `sort` via `z.enum(...).catch(...)`).
- Valores de `settings` são validados por `settingsSchema`; novos campos **DEVEM** ter limites (`min`/`max`/`enum`).

### 4.6 Configuração
- Configuração de infraestrutura: variáveis de ambiente lidas **somente** em `config/env.ts`, validadas por Zod, documentadas em `.env.example` e no PROJECT_CONTEXT §10.
- Preferências do usuário: tabela `settings` via `SettingsService`. Uma configuração exposta na UI **DEVE** ter efeito real (coberto por teste) ou não ser exibida.
- Caminhos **DEVEM** ser absolutos dentro de `AppConfig.paths`.

### 4.7 Dependências
- Antes de adicionar dependência: justificar no PR (necessidade, alternativa nativa, licença, manutenção, tamanho, superfície de ataque). Licenças copyleft ou não comerciais exigem aprovação e registro em ADR.
- Toda mudança de dependência **DEVE** atualizar `package-lock.json` ou `requirements*.txt` no mesmo commit.
- Proibido adicionar dependências que façam chamadas de rede em tempo de execução (telemetria, analytics).

### 4.8 Lint e formatação
- **TS/React:** Oxlint (`.oxlintrc.json`, `npm run lint`). Categoria `correctness` = erro (bloqueia o CI); `suspicious` = aviso. O ESLint/typescript-eslint não foi adotado porque não suporta TypeScript 7 (dez/2026).
- **Python:** Ruff (`workers/transcription/ruff.toml`, `npm run lint:worker`) com regras explícitas `E4/E7/E9/F/I/UP/B` — não depender dos padrões da versão.
- Supressão só por linha, com motivo: `// oxlint-disable-next-line <regra> -- <motivo>`; `# noqa: <código>  <motivo>`. Desligar ou rebaixar uma regra no arquivo de config exige motivo registrado aqui. Hoje: `oxc/no-async-endpoint-handlers` (específica do Express; o Fastify trata handlers `async`), `unicorn/no-array-sort` (ordenar arrays locais no lugar é intencional, ex.: `sortByTime`), `unicorn/consistent-function-scoping` (auxiliares ficam perto do uso) e `import/no-unassigned-import` liberada para `*.css`.
- **React:** nada de `setState` síncrono em efeito para espelhar props: derive no render (padrão rascunho: `draft ?? valorDoServidor`). Refs só são lidas/escritas em handlers e efeitos, nunca no render. Fallbacks de lista em hooks usam constante de módulo, não `?? []`.
- Não há formatador automático: siga o estilo existente (2 espaços, aspas simples, ponto e vírgula, vírgula final em multilinha no TS; PEP 8 com linhas ≤ 120 no Python) e não reformate arquivos inteiros em PRs funcionais. `ruff format` não é exigido (reformataria 3 arquivos).

## 5. Padrões de segurança

O modelo de ameaça atual: **aplicação local de um único usuário**. Ameaças relevantes: páginas web maliciosas abertas no navegador do usuário (DNS rebinding, CSRF ao loopback), arquivos de mídia malformados, nomes de arquivo hostis, modelos baixados adulterados, outros processos locais.

| Tema | Regra |
|---|---|
| Rede | O servidor **DEVE** escutar em `127.0.0.1` por padrão. Com `HOST` fora de loopback, `assertSafeBinding` impede a inicialização sem `APP_PASSWORD` — **NÃO DEVE** ser removido. Exposição na internet só atrás de proxy HTTPS com `COOKIE_SECURE=true` |
| Host / DNS rebinding | O hook `onRequest` de `server.ts` recusa `Host` ausente ou fora de `ALLOWED_HOSTS` (403) e **NÃO DEVE** ser removido ou enfraquecido |
| Autenticação / sessões | Senha única opcional (`modules/auth`, ADR 0006): hook `onRequest` global protege todo `/api/*` exceto a lista `PUBLIC_API` (`health` e `auth/*`); cookie assinado `HttpOnly`/`SameSite=Strict`. Rotas novas ficam protegidas por padrão; **NUNCA** adicionar rota à `PUBLIC_API` sem justificativa e teste, nem implementar autenticação ad hoc em uma rota. Contas individuais e autorização por recurso **não existem** (AUTH-002) |
| Cabeçalhos HTTP | `SECURITY_HEADERS` (`server.ts`) em toda resposta: CSP só `'self'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`. O frontend **NÃO DEVE** depender de scripts inline nem de recursos externos (CDN, fontes remotas) |
| Licenças de modelos | Padrões **DEVEM** ter licença que permita uso comercial. Modelos não comerciais só como opção explícita, bloqueáveis por `ALLOW_NONCOMMERCIAL_MODELS` (`translation/policy.ts`) |
| CSRF / Origin | Métodos que alteram estado (`POST`, `PATCH`, `PUT`, `DELETE`) com `Origin` cujo host não está em `ALLOWED_HOSTS` (inclusive `null`) **DEVEM** ser recusados (403, `isAllowedOrigin`). Ausência de `Origin` é aceita (clientes não-navegador). Novas rotas **NÃO DEVEM** usar métodos `GET` para ações com efeito colateral |
| Validação e sanitização | §4.5. Nomes exibíveis via `sanitizeDisplayName`; extensões via `safeExtension`; internamente arquivos usam UUID e nomes fixos (`source.<ext>`) |
| Caminhos | Todo caminho derivado de entrada ou de dado persistido **DEVE** passar por `safeJoin(base, ...)`. `path.join` com dado não confiável é proibido |
| Processos | `runProcess` com array de argumentos; **NUNCA** `exec`, `shell: true` ou interpolação em string de comando. Arquivos passados ao FFmpeg **DEVEM** ser caminhos internos controlados (ex.: `burn.ass` relativo ao `cwd`) |
| Conteúdo de legenda | Texto em ASS **DEVE** passar por `escapeAssText` (bloqueia override tags). Texto em SRT/VTT é texto puro; a UI React não usa `dangerouslySetInnerHTML` e **NÃO DEVE** passar a usar |
| Uploads | Streaming para disco, limite de tamanho, validação de conteúdo com ffprobe, original nunca modificado |
| OWASP | A01/A05: loopback + Host; A03 Injeção: SQL só com parâmetros `?` — interpolação permitida apenas de nomes de coluna vindos de mapas internos (`COL`, `sortMap`); A08 Integridade: modelos baixados **DEVEM** ter `revision` (SHA de commit) fixada em `services/models.py` (verificado por pytest); A06 Componentes: `npm audit --audit-level=high` e `pip-audit` no CI; achados moderados aceitos ficam registrados no roadmap |
| Criptografia | Não há dados criptografados. SHA-256 é usado só para deduplicação, não para segurança |
| Segredos | Ver política abaixo |
| Banco | Arquivo local com permissões do usuário; nunca versionado (`storage/**` no `.gitignore`); sem credenciais |
| Contêineres | Não utilizados. Se forem introduzidos: usuário não root, imagem fixada por digest, sem segredos na imagem |
| Logs seguros | Não logar conteúdo de transcrições/traduções, corpos de requisição ou variáveis de ambiente. Caminhos e ids de projeto são aceitáveis em nível `debug`/`warn` |
| Privacidade / LGPD | Mídia e transcrições podem conter dados pessoais de terceiros (voz, nomes). Enquanto o uso for pessoal e local, o titular do tratamento é o próprio usuário; o software **DEVE**: não transmitir dados a terceiros sem ação explícita, permitir exclusão completa (projeto + artefatos internos), não criar cópias fora de `storage/` e `OUTPUT_DIR`. Uso como serviço (SaaS) exigirá avaliação LGPD formal antes da implementação |

### Política de não versionamento de credenciais e dados confidenciais
1. **NUNCA** versionar: `.env`, chaves de API, tokens (Hugging Face, Ollama remoto, provedores futuros), certificados, bancos SQLite, mídia de usuários, transcrições reais, modelos de IA.
2. Novos segredos entram apenas como variáveis em `config/env.ts` com placeholder em `.env.example` (valor vazio ou fictício).
3. Logs, mensagens de erro e respostas da API **NÃO DEVEM** conter segredos.
4. Se um segredo for commitado: considere-o comprometido, revogue-o imediatamente e só depois remova do histórico (reescrita de histórico exige autorização).
5. Antes de cada commit, revise `git status`/`git diff --cached` procurando arquivos de `storage/`, `.env`, `*.db`, mídias e `Meus Projetos/`.

## 6. Banco de dados

| Tema | Padrão |
|---|---|
| Modelagem | Tabelas no plural (`projects`, `segments`, `jobs`, `settings`); colunas `snake_case`; PK `id TEXT` com UUID v4 (`newId()`) |
| Mapeamento | Conversão `snake_case` ↔ `camelCase` somente em `sqlite.ts` (`toProject`, `COL`, etc.). Booleanos como `INTEGER 0/1`; JSON como `TEXT` (validar/parsear com fallback seguro) |
| Datas | `TEXT` ISO-8601 UTC (`new Date().toISOString()`) |
| Relacionamentos | FK com `ON DELETE CASCADE` para dados filhos do projeto. `foreign_keys = ON` é obrigatório |
| Constraints | Novas colunas **DEVEM** ter `NOT NULL DEFAULT` quando houver valor natural. Enums validados no código (TS `as const` + Zod); `CHECK` **PODE** ser adicionado em novas tabelas. Tabelas existentes não recebem `CHECK` (exigiria reconstrução da tabela — decisão em roadmap §9) |
| Índices | Criar índice para toda coluna usada em `WHERE`/`ORDER BY` frequente (existentes: status, hash, `(project_id, idx)`, `(status, created_at)`) |
| Migrations | Acrescentar **nova string ao final** de `MIGRATIONS` em `database/db.ts`. **NUNCA** editar, reordenar ou remover uma migration já publicada. Cada migration roda em transação e incrementa `user_version`. Mudanças destrutivas (drop/rename) exigem aprovação e plano de backup |
| Transações | Operações com múltiplas escritas relacionadas **DEVEM** usar `db.transaction` (ex.: `replaceForProject`). Verificar-e-criar síncrono sem `await` no meio (ex.: `enqueue`) é seguro com um único processo; passa a exigir transação se houver mais de um processo escrevendo (ver roadmap §9) |
| Consultas | Sempre parâmetros `?`. Nada de interpolar valores do usuário. `SELECT *` aceitável apenas com mapeador central |
| Paginação | `limit` + `offset`, `limit` máximo 200 na API (`/api/projects`) |
| Concorrência | Um único processo escreve no banco; better-sqlite3 é síncrono. Não abrir o mesmo arquivo em outro processo de escrita (o worker Python não acessa o banco) |
| Integridade de arquivos | Banco e `storage/projects/<id>/` andam juntos: ao excluir o projeto, remover ambos; nunca apagar `OUTPUT_DIR` automaticamente |
| Backup / recuperação | `npm run backup` (`scripts/backup.sh`): banco via API de backup do SQLite + `storage/projects/`. Restauração: parar o servidor e copiar de volta. Migrations destrutivas **DEVEM** ser precedidas de backup |
| Retenção | Dados ficam até exclusão pelo usuário. Não implementar expurgo automático sem aprovação |
| Portabilidade | Novos acessos a dados **DEVEM** entrar pelas interfaces em `database/types.ts` para preservar a troca futura de SQLite (ADR 0004) |

## 7. APIs e integrações

| Tema | Padrão |
|---|---|
| Prefixo e recursos | Tudo sob `/api`; recursos no plural (`/projects`, `/segments`, `/models`); ações não-CRUD como sub-recurso verbal com `POST` (`/projects/:id/process`, `/cancel`, `/save`) |
| Métodos | `GET` leitura sem efeitos colaterais; `POST` ações/criação; `PATCH` atualização parcial; `PUT` substituição/mescla de documento (estilo); `DELETE` exclusão |
| Versionamento | Não versionada (cliente e servidor são distribuídos juntos). Quebra de contrato exige alteração coordenada de `api.ts`, `types.ts` e README no mesmo commit. Se surgir cliente externo, introduzir `/api/v1` via item aprovado |
| Contratos | Tipos do frontend em `apps/frontend/src/types.ts` **DEVEM** espelhar `database/types.ts`; mudanças em um exigem o outro |
| Validação | Zod em toda entrada (§4.5) |
| Autenticação / autorização | Inexistentes (ver §5) |
| Paginação | `limit`/`offset`; resposta `{ items, total }` |
| Rate limiting | Não aplicado (uso local). Obrigatório antes de qualquer exposição de rede |
| Erros | `{ error: code, message }`, status HTTP correto (400 validação, 404 inexistente, 409 conflito de estado, 5xx interno com `internal_error`) |
| Idempotência | Enfileirar é idempotente por projeto (`already_queued`). Etapas do pipeline são idempotentes por artefato. Novas ações que disparam jobs **DEVEM** manter essa garantia |
| Limites | `bodyLimit` 64 KB para JSON; uploads limitados por `MAX_UPLOAD_MB`/`MAX_BATCH_FILES` |
| Webhooks | Não aplicáveis |
| Compatibilidade retroativa | Dados persistidos (estilo JSON, settings JSON) **DEVEM** continuar lendo versões antigas (mesclar com defaults, como `safeParseStyle`) |
| Documentação | Toda rota nova ou alterada **DEVE** ser refletida na tabela "API REST" do README e, se mudar comportamento, no PROJECT_CONTEXT |
| Integrações de saída | Timeout **e** `AbortSignal` obrigatórios (ex.: Ollama com `OLLAMA_TIMEOUT_MS` + `AbortSignal.any`); cancelamento do usuário continua `AbortError`; falha deve virar `AppError`/erro de job legível; URLs vêm de `config` |

## 8. Testes e qualidade

### 8.1 Suites existentes

| Suite | Comando | Escopo | Requisitos |
|---|---|---|---|
| Unitários backend | `npm test` (roda backend e frontend) | `apps/backend/tests/*.test.ts` (Vitest): legendas, operações do editor, ASS, caminhos, banco em `:memory:`, todas as rotas HTTP (`app.inject` via `tests/helpers/app.ts`), `QueueRunner` com worker simulado, Ollama com servidor local | Nenhum (nem FFmpeg nem modelos; usa `/bin/sh` para um ffprobe simulado) |
| Integração E2E | `npm run test:integration` | Pipeline real: upload → ffmpeg → Whisper `small` → NLLB → SRT → edição → burn-in, em diretórios temporários | ffmpeg, venv, modelos em `storage/models`, fixture `tests/fixtures/jfk.mp4` (não versionada; `npm run fixtures` prepara; sem ela a suite é pulada, ou **falha** com `REQUIRE_E2E=1`) |
| Componentes frontend | `npm test` (ou `npm run test -w apps/frontend`) | `apps/frontend/tests/*.test.tsx` (Vitest + jsdom + Testing Library): edição de texto e tempo no `SegmentList`, limites de arraste da `Timeline` | Nenhum |
| Worker | `workers/transcription/.venv/bin/python -m pytest workers/transcription/tests` | Funções puras do worker e protocolo | venv |
| Tipos | `npm run typecheck` | Backend + frontend | — |

Páginas inteiras (com roteador e API) ainda não têm teste automatizado; continuam exigindo verificação manual.

### 8.2 Regras
- **Unitário:** toda lógica pura nova (domínio de legendas, parsers, validadores, mapeadores) **DEVE** ter teste unitário no mesmo PR.
- **Componentes:** correção de defeito em componente React **DEVE** vir com teste em `apps/frontend/tests/` que falhe sem a correção. Interagir como o usuário (`@testing-library/user-event`), não chamar handlers diretamente.
- **Rotas:** novas rotas ou correções de rota **DEVEM** ter teste (caso feliz + ao menos um erro) usando `createTestApp()` de `tests/helpers/app.ts`, que reproduz o wiring de `src/index.ts` (o bug ENG-001 só aparecia com esse wiring). `app.inject` preenche um `Host` padrão: comportamento dependente de `Host` ausente exige socket real (ver `tests/routes.test.ts`).
- **Regressão:** toda correção de bug **DEVE** vir com teste que falha antes e passa depois, quando tecnicamente viável.
- **Integração:** alterações em `queue/runner.ts`, `transcription/client.ts`, `export/*`, `media/*` ou no worker **DEVEM** rodar `REQUIRE_E2E=1 npm run test:integration` localmente e informar o resultado no PR (ou declarar explicitamente que não foi possível e por quê).
- **Isolamento:** testes **NÃO DEVEM** escrever fora de diretórios temporários (inclusive `OUTPUT_DIR`) e **DEVEM** removê-los ao final.
- **Segurança:** validadores de caminho, nomes e escapes (ASS, `safeJoin`) **DEVEM** ter casos hostis (`../`, separadores, controles, `{\` etc.).
- **Carga/desempenho:** não há testes de carga; mudanças de desempenho **DEVEM** apresentar medição antes/depois (tempo de pipeline no fixture, memória pico) no PR.
- **Mocks/fixtures:** preferir dados em memória e funções puras a mocks. Não mockar SQLite (use `:memory:`). Mídias de fixture ficam em `tests/fixtures/` e não são versionadas.
- **Cobertura:** não há meta numérica (não configurada). O critério é: todo caminho de domínio e todo bug corrigido coberto.

### 8.3 Critério mínimo de aprovação de qualquer mudança
`npm run typecheck` ✔ · `npm run lint` sem erros ✔ · `npm test` ✔ · `npm run build` ✔ · Ruff + pytest ✔ (se tocou o worker) · integração ✔ (se tocou o pipeline) · `npm audit --audit-level=high` sem achados (se mudou dependências) · documentação atualizada · nenhum arquivo proibido no diff. O CI (`.github/workflows/ci.yml`) executa os itens que não exigem modelos.

## 9. Git e GitHub

| Tema | Padrão |
|---|---|
| Branches | `main` é a branch estável; `develop` é a branch de integração do trabalho contínuo (decisão do responsável em 2026-12-20: commits diretos em `develop`, sem PR por ajuste; `develop` → `main` quando o responsável decidir). Branches curtas `tipo/descricao-curta` continuam válidas para trabalho isolado. Não commitar direto em `main` (proteção ainda não configurada no GitHub) |
| Commits | Histórico existente usa mensagens descritivas em PT-BR no imperativo/3ª pessoa ("Salva o vídeo legendado…"). Manter: título ≤ 72 caracteres em PT-BR descrevendo o efeito; corpo explicando o porquê; referenciar ID do roadmap quando houver (`ENG-001`) |
| Pull requests | Descrição com: objetivo, itens do roadmap, riscos, como foi testado (comandos e resultados), atualizações de documentação. Um assunto por PR |
| Code review | Revisor verifica a checklist do §15. Mudanças em segurança, persistência, protocolo do worker ou arquitetura exigem revisão humana |
| Versionamento | SemVer. Fonte única em runtime: `version` do `package.json` da raiz (lido por `config/env.ts`). Os `package.json` dos apps **DEVEM** acompanhar a mesma versão |
| Tags / releases | Inexistentes. Quando houver: tag `vX.Y.Z` em `main` + notas a partir do roadmap (itens concluídos) |
| Histórico | Não reescrever histórico publicado sem autorização |
| Publicação | O repositório possui remoto no GitHub. Antes de push, verificar ausência de mídia de usuário, `.env`, bancos e modelos |

**Não versionar** (já coberto pelo `.gitignore`, salvo indicação): `node_modules/`, `dist/`, `*.tsbuildinfo`, `.env`, `.venv/`, `__pycache__/`, `.pytest_cache/`, `storage/**` (exceto `.gitkeep`), `tests/fixtures/*.mp4|*.flac`, `logs/`, `Meus Projetos/`, `backups/`, `*.db`, modelos de IA, arquivos de IDE pessoais. Os 3 projetos de teste versionados por engano em `175cdbd` foram desversionados, mas continuam no histórico (DEVOPS-004).

## 10. Infraestrutura e DevOps

| Tema | Padrão atual / regra |
|---|---|
| Ambientes | Desenvolvimento (`scripts/dev.sh`) e produção local (`scripts/start.sh`). Não há homologação nem servidor |
| Docker | Não utilizado. Não introduzir sem item aprovado |
| Variáveis de ambiente | `.env` na raiz, criado a partir de `.env.example` pelo `install.sh` |
| CI/CD | GitHub Actions (`.github/workflows/ci.yml`) em PRs e em push na `main`/`develop`: `npm ci`, typecheck, lint, testes (backend e frontend), build, `npm audit`, Ruff, pytest, `pip-audit`. Actions fixadas por SHA (com a versão em comentário); atualizar o SHA junto com a versão. A `main` é protegida (DEVOPS-001): os 2 jobs são obrigatórios inclusive para administradores, histórico linear, sem force-push nem exclusão. Para levar a `develop` à `main`, espere o CI da `develop` ficar verde e rode `git push origin develop:main` |
| Build | `npm run build` (frontend primeiro, depois backend). `start.sh` exige `apps/frontend/dist` |
| Deploy | Manual: `git pull` → `./scripts/install.sh` (ou `npm install` + `npm run build`) → reiniciar `start.sh` |
| Health check | `GET /api/health` → `{ ok, version }`; `scripts/doctor.sh` para o ambiente |
| Logs | Pino via Fastify no stdout, nível `LOG_LEVEL`. Sem arquivo/rotação |
| Monitoramento | Inexistente; desnecessário para uso pessoal. Reavaliar se houver exposição de rede |
| Backup / recuperação | `npm run backup` (§6) |
| Scripts | Bash com `set -euo pipefail` (exceto `doctor.sh`, que tolera falhas): `install`, `start`, `dev`, `doctor`, `fixtures`, `backup`. Novos scripts **DEVEM** ser idempotentes, não usar `sudo` automaticamente e não executar (`source`) o `.env` |

## 11. Observabilidade

| Tema | Padrão |
|---|---|
| Logs estruturados | Usar o logger do Fastify (`ctx.log`, `req.log`, `log.child({ worker: task })`) com objeto de contexto + mensagem curta: `log.error({ err, project: id }, 'pipeline falhou')`. `console.*` só em `index.ts` antes do logger existir |
| Níveis | `error`: falha que afeta o usuário (job falhou, 5xx); `warn`: degradação recuperável (jobs reenfileirados, upload rejeitado); `info`: ciclo de vida (início/encerramento); `debug`: detalhes de processos; `trace`: não usado |
| Identificador de requisição | Fastify gera `reqId` por requisição e o inclui nos logs de `req.log`. Logs da fila **DEVEM** incluir `project` e, quando útil, `job` |
| Worker | Logs técnicos no stderr; o backend guarda os últimos 8 KB (`stderrTail`) e expõe no máximo 400 caracteres na mensagem de erro |
| Métricas / tracing / alertas | Não implementados e não exigidos no estágio atual |
| Auditoria | Não aplicável (usuário único). Tempos do job (`started_at`, `finished_at`, `attempts`, `error`) em `jobs` são o registro operacional |
| Erros | Mensagem ao usuário (PT-BR, `projects.error`) separada do log técnico |

## 12. Documentação técnica

| O quê | Onde |
|---|---|
| Visão de produto, instalação, uso, tabela de API, variáveis | `README.md` |
| Funcionamento real, arquitetura, fluxos, modelo de dados, estado das funcionalidades | `PROJECT_CONTEXT.md` |
| Normas | Este documento |
| Problemas, melhorias, prioridades | `TECHNICAL_ROADMAP.md` |
| Decisões arquiteturais | `docs/adr/NNNN-titulo-curto.md` (numeração sequencial, PT-BR, seções Contexto / Decisão / Alternativas / Consequências). Decisão substituída: marcar "Substituída por ADR NNNN", nunca apagar |
| Notas rápidas para agentes | `AGENTS.md` (curto; aponta para estes documentos) |
| Código | JSDoc/docstrings de contrato (§4.3) |

Regras: alterar comportamento observável ⇒ atualizar README e/ou PROJECT_CONTEXT no mesmo PR. Nova variável de ambiente ⇒ `.env.example` + README + PROJECT_CONTEXT §10. Nova dependência de sistema ⇒ `install.sh`, `doctor.sh` e README.

## 13. Fluxo obrigatório de desenvolvimento

1. **Compreender a demanda** e o critério de pronto.
2. **Consultar `PROJECT_CONTEXT.md`** — módulos e fluxos envolvidos.
3. **Consultar este documento** — regras aplicáveis.
4. **Consultar `TECHNICAL_ROADMAP.md`** — existe item relacionado? há dependências ou lacunas conhecidas?
5. **Investigar o código** dos módulos envolvidos (documentos podem estar desatualizados; o código prevalece).
6. **Planejar**: para mudanças estruturais, de segurança, de persistência ou de protocolo, escrever o plano (e ADR quando aplicável) antes de codar.
7. **Implementar incrementalmente**, em commits pequenos.
8. **Testar** (§8.3).
9. **Validar segurança e regressões** (§5, §15).
10. **Atualizar documentação** (§12) e o status no roadmap.
11. **Revisar** o diff completo (inclusive arquivos não intencionais).
12. **Preparar commit/PR** (§9).

## 14. Regras específicas para agentes de IA

1. Ler os três documentos antes de qualquer tarefa que altere código, configuração ou documentação relevante.
2. Não modificar a arquitetura (§3.6) sem justificativa e autorização explícita do responsável.
3. Não remover funcionalidades, rotas, colunas, settings ou arquivos existentes sem autorização.
4. Não reescrever módulos inteiros sem necessidade comprovada e aprovada; preferir mudanças cirúrgicas.
5. Não inventar requisitos; perguntar quando o comportamento esperado não estiver claro.
6. Não criar duplicações de utilitários existentes (`runProcess`, `safeJoin`, `AppError`, `fixTiming`, `toSrt`, `api.ts`).
7. Não ignorar, desativar ou enfraquecer testes existentes para fazer algo passar.
8. Não adicionar dependências sem avaliar impacto (§4.7) e declarar no relatório.
9. Não expor informações sensíveis em código, logs, commits, PRs ou mensagens.
10. Não alterar `.env`, `storage/`, `Meus Projetos/`, modelos ou configurações de execução do usuário sem autorização.
11. Não executar migrações destrutivas, reescrever histórico Git, fazer commit ou push sem autorização explícita.
12. Não declarar tarefa concluída sem executar as validações do §8.3 e relatar os resultados reais (inclusive falhas e etapas puladas).
13. Ao encontrar divergência entre documento e código, sinalizar e propor correção — nunca "corrigir" o código para bater com documento desatualizado sem confirmação.
14. Desvios aprovados destes padrões **DEVEM** ser registrados (no PR e, se permanentes, neste documento ou em ADR).
15. Ao final, informar arquivos alterados, testes executados e itens do roadmap afetados.

## 15. Critérios de conformidade

Uma mudança está conforme quando **todas** as respostas aplicáveis forem "sim":

| # | Verificação | Como verificar |
|---|---|---|
| C1 | Tipos passam | `npm run typecheck` sem erros |
| C2 | Testes unitários passam | `npm test` |
| C3 | Worker testado (se alterado) | `pytest` verde |
| C4 | Pipeline real testado (se `runner`, `client`, `output`, `media`, worker alterados) | `npm run test:integration` verde, com fixture presente (não "skipped") |
| C5 | Nova lógica/bugfix tem teste | Diff contém teste correspondente |
| C6 | Toda entrada nova validada | Zod/`assertValidId`/regex de lista branca no ponto de entrada |
| C7 | Nenhum caminho com dado não confiável fora de `safeJoin` | `git diff` + `grep -n "path.join" ` nos arquivos alterados |
| C8 | Nenhum processo fora de `services/process.ts` | `grep -rn "child_process" apps/backend/src` só em `services/process.ts` |
| C9 | SQL só com parâmetros | `grep -n "\${" ` em `database/` mostra apenas nomes de coluna de mapas internos |
| C10 | Erros no contrato | Nenhuma resposta de erro com 2xx; 404 para inexistente; 409 para conflito; 5xx sem código interno |
| C11 | Migrations apenas acrescentadas | Diff de `database/db.ts` não altera entradas anteriores de `MIGRATIONS` |
| C12 | Nada proibido versionado | `git diff --cached --name-only` sem `.env`, `storage/`, `*.db`, mídia, `Meus Projetos/`, `backups/` |
| C13 | Textos de UI em PT-BR | Revisão do diff do frontend |
| C14 | Documentação sincronizada | README/PROJECT_CONTEXT/roadmap/ADR atualizados conforme §12 |
| C15 | Sem dependência nova não justificada | Diff de `package.json`/`requirements*.txt` acompanhado de justificativa |

### Registro de desvios aprovados

| Data | Regra | Desvio | Justificativa | Aprovado por |
|---|---|---|---|---|
| — | — | Nenhum desvio aprovado registrado até 2026-12-20 | — | — |
