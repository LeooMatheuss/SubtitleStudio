<div align="center">

<img src="docs/assets/logo.svg" alt="Subtitle Studio" width="420" />

# Subtitle Studio

**Transcrição, tradução e legendagem automática de vídeos — 100% local.**

Importe vídeos em inglês (ou outros idiomas), gere transcrições sincronizadas com IA,
traduza para português brasileiro e revise tudo em um editor visual, sem enviar
nenhum arquivo para a nuvem.

![Node](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-required-007808?logo=ffmpeg&logoColor=white)
![Status](https://img.shields.io/badge/status-Fase%202-blue)

</div>

---

## Sumário

- [Visão geral](#visão-geral)
- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
- [Docker](#docker)
- [Uso](#uso)
- [Configuração](#configuração)
- [API REST](#api-rest)
- [Testes](#testes)
- [Backup](#backup)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Roadmap](#roadmap)
- [Licenças dos modelos](#licenças-dos-modelos)
- [Documentação técnica](#documentação-técnica)

---

## Visão geral

O Subtitle Studio é um estúdio pessoal de legendagem que roda inteiramente no
computador do usuário. O fluxo completo é feito pela interface gráfica, sem
necessidade de terminal ou conhecimento de parâmetros de IA:

```
Importar → Extrair áudio → Detectar idioma → Transcrever → Traduzir (PT-BR)
        → Sincronizar → Revisar no editor → Exportar SRT / VTT
```

Após a instalação dos modelos, **nenhuma conexão com a internet é necessária**.
A arquitetura foi desenhada com camadas desacopladas (persistência, provedores de
IA e armazenamento) para permitir uma futura evolução para SaaS.

## Funcionalidades

### Importação e processamento
- Vídeos **MP4, MKV, MOV, AVI, WEBM, M4V** e áudios **MP3, WAV, M4A, AAC, FLAC, OGG**
- Arrastar e soltar, seleção múltipla, até **100 arquivos por lote**
- Upload em streaming (o arquivo nunca é carregado inteiro na memória)
- Validação do conteúdo real via ffprobe, detecção de duplicados por hash SHA-256
- Fila persistente com **retomada automática** após fechamento inesperado
- Pausar, retomar, cancelar e reprocessar; uma falha nunca interrompe o lote

### Transcrição — Faster-Whisper
- Modelos `tiny`, `base`, `small`, `medium` e `large-v3`, com recomendação automática conforme o hardware
- CPU com quantização **INT8** (GPU não obrigatória) ou CUDA quando disponível
- Detecção automática de idioma, **VAD** para silêncios, timestamps por palavra
- Indicador de confiança por segmento e remoção de repetições

### Tradução contextual
- **Ollama** (LLM local, padrão `qwen2.5:7b`, Apache 2.0) ou **NLLB-200** offline (só uso não comercial), por meio de provedores intercambiáveis
- Página **Vídeos legendados**: acompanha os vídeos em legendagem e baixa os prontos, salvos em `Meus Projetos/<nome do vídeo>/`
- Aparência da legenda: tamanho, cor das letras e fundo preto, com prévia na mesma proporção do vídeo final
- Aviso na interface quando o Ollama não responde ou o modelo ainda não foi baixado
- Tradução por **frases completas** com redistribuição proporcional nos segmentos, preservando os timestamps originais
- Tradução ignorada automaticamente quando o idioma de origem já é o de destino

### Sincronização
- Limites configuráveis de linhas, caracteres por linha, duração mínima/máxima, intervalo e velocidade de leitura (CPS)
- Sem sobreposição de legendas; o início acompanha sempre a fala

### Editor visual
- **Player** com play/pause, volume, velocidade, avanço/retrocesso e seek por HTTP Range
- **Overlay de legenda ao vivo**, sincronizado com o vídeo (PT-BR ou original)
- **Linha do tempo** com zoom: mover blocos e ajustar início/fim arrastando
- Editar texto e tempos, **dividir, unir, duplicar, excluir e inserir** legendas
- **Buscar e substituir** em lote
- **Estilo por projeto**: fonte, tamanho, cor, negrito, contorno, sombra, fundo, opacidade e posição, com presets (Clássico, Cinematográfico, Minimalista, YouTube, Shorts/Reels, Destaque)
- Salvamento automático e atalhos de teclado

### Histórico de projetos
- Todos os projetos ficam salvos (vídeo, transcrição, tradução e estilo) até serem excluídos
- Busca, filtros por status, exclusão individual e **limpeza da lista**, preservando projetos em processamento

### Exportação e pasta "Meus Projetos"
- Ao fim do processamento, o **vídeo com as legendas incorporadas** é salvo automaticamente em `Meus Projetos/<nome do vídeo>/`, junto com os arquivos SRT/VTT
- O botão **Salvar vídeo** (ou `Ctrl+S`) renderiza de novo com texto e estilo atuais e **sobrescreve** o arquivo anterior de forma atômica — nunca fica um arquivo parcial
- Alterações de texto ou estilo marcam o projeto como pendente até o próximo salvamento
- **SRT** e **VTT** traduzidos e na língua original, nomeados a partir do vídeo
- O vídeo salvo não é apagado ao excluir o projeto — é o seu resultado final

## Arquitetura

```
┌──────────────────────┐   HTTP (localhost)   ┌───────────────────────────┐
│  Frontend            │ ───────────────────▶ │  Backend (Fastify)        │
│  React + Vite +      │                      │  REST API · fila · SQLite │
│  Tailwind            │ ◀─────────────────── │  validação · legendas     │
└──────────────────────┘                      └──────┬──────────────┬─────┘
                                                     │ spawn        │ spawn
                                          stdin/stdout JSONL        │
                                                     ▼              ▼
                                       ┌──────────────────────┐ ┌────────┐
                                       │ Worker Python        │ │ FFmpeg │
                                       │ Faster-Whisper       │ │ ffprobe│
                                       │ NLLB (CTranslate2)   │ └────────┘
                                       └──────────────────────┘
```

| Camada | Tecnologia |
|---|---|
| Interface | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, Lucide |
| API | Node.js 22, TypeScript, Fastify 5, Zod |
| Persistência | SQLite (better-sqlite3) atrás de interfaces de repositório |
| IA | Python, Faster-Whisper, CTranslate2, SentencePiece, NLLB-200 |
| Mídia | FFmpeg / FFprobe |

As decisões de arquitetura estão documentadas em [`docs/adr/`](docs/adr):

| ADR | Tema |
|---|---|
| [0001](docs/adr/0001-worker-python-subprocess.md) | Worker de IA como subprocesso com protocolo JSON Lines |
| [0002](docs/adr/0002-sincronizacao-e-traducao-contextual.md) | Segmentação por palavras e tradução por frases |
| [0003](docs/adr/0003-modelos-e-licenca.md) | Modelos padrão e licenciamento |
| [0004](docs/adr/0004-persistencia-e-fila.md) | Persistência, fila e retomada |
| [0005](docs/adr/0005-saida-de-video.md) | Vídeo legendado (burn-in) em "Meus Projetos" |
| [0006](docs/adr/0006-acesso-e-licenca-para-servico.md) | Login por senha única, falha fechada, tradutor padrão com licença comercial e Docker |

## Requisitos

| Componente | Versão |
|---|---|
| Sistema | Ubuntu 22.04+ (outras distribuições Linux devem funcionar) |
| Node.js | 20.11 ou superior |
| Python | 3.10 ou superior, com `venv` (testado em 3.14; versões anteriores não verificadas) |
| FFmpeg | 5 ou superior, com libass |
| Disco | ~1,2 GB para os modelos padrão |
| GPU | Opcional (CUDA) |

```bash
sudo apt update
sudo apt install -y nodejs npm python3 python3-venv ffmpeg
```

## Instalação

```bash
git clone <url-do-repositorio> subtitle-studio
cd subtitle-studio
./scripts/install.sh
```

O script verifica as dependências, cria o `.env`, instala os pacotes Node.js,
cria o ambiente virtual Python e compila a aplicação.

Em seguida, baixe os modelos pela tela **Modelos de IA** ou pelo terminal:

```bash
cd workers/transcription
echo '{"task":"download_model","params":{"kind":"whisper","id":"small"}}' | .venv/bin/python main.py
echo '{"task":"download_model","params":{"kind":"translation","id":"nllb-200-distilled-600M"}}' | .venv/bin/python main.py
```

Para verificar o ambiente a qualquer momento:

```bash
./scripts/doctor.sh
```

## Docker

Imagem única (API + interface + worker Python + FFmpeg). A porta é publicada só em
`127.0.0.1`, e o login é obrigatório no contêiner.

```bash
cp .env.example .env          # defina APP_PASSWORD (12+ caracteres)
mkdir -p "Meus Projetos"      # pasta dos vídeos legendados, montada no contêiner
docker compose up -d --build  # http://localhost:3000
```

Com o Ollama também em contêiner (perfil `ollama`):

```bash
docker compose --profile ollama up -d --build
docker compose exec ollama ollama pull qwen2.5:7b
```

Para usar o Ollama já instalado no host, defina `DOCKER_OLLAMA_URL=http://host.docker.internal:11434`
(o Ollama do host precisa escutar em uma interface acessível pelo Docker).

- Volume `storage`: banco, projetos, modelos de IA e segredo de sessão. Baixe os modelos
  Whisper pela tela **Modelos de IA** na primeira execução.
- `./Meus Projetos` → `/data/output`: vídeos legendados, visíveis no host. `APP_UID`
  (padrão 1000) deve ser o UID do seu usuário.
- O contêiner roda sem root, sem capabilities e com `no-new-privileges`.

## Uso

```bash
./scripts/start.sh
```

Acesse **http://localhost:3000**.

1. Arraste vídeos para o **Dashboard** ou use **Novo projeto**
2. Escolha o idioma de origem (ou detecção automática), o modelo e o motor de tradução
3. Acompanhe o progresso na **Fila de processamento**
4. Abra o projeto em **Meus projetos** para revisar no editor
5. Baixe as legendas `.srt` / `.vtt`

### Atalhos do editor

| Tecla | Ação |
|---|---|
| `Espaço` | Reproduzir / pausar |
| `←` / `→` | Voltar / avançar 5 s (`Shift`: 1 s) |
| `↑` / `↓` ou `K` / `J` | Legenda anterior / próxima |
| `Ctrl` + `S` | Salvar (o salvamento já é automático) |

### Modo desenvolvimento

```bash
./scripts/dev.sh
```

Backend com recarga automática na porta 3000 e frontend Vite em
`http://localhost:5173`, com proxy para a API.

## Configuração

As variáveis de ambiente ficam em `.env` (modelo em [`.env.example`](.env.example)):

| Variável | Padrão | Descrição |
|---|---|---|
| `HOST` | `127.0.0.1` | Interface de rede do servidor |
| `PORT` | `3000` | Porta HTTP |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Hosts aceitos (proteção contra DNS rebinding) |
| `STORAGE_DIR` | `./storage` | Projetos, temporários, modelos e banco |
| `MODELS_DIR` | `STORAGE_DIR/models` | Diretório dos modelos de IA |
| `OUTPUT_DIR` | `./Meus Projetos` | Pasta dos vídeos legendados |
| `MAX_UPLOAD_MB` | `10240` | Tamanho máximo por arquivo |
| `MAX_BATCH_FILES` | `100` | Arquivos por lote |
| `PYTHON_BIN` | `./workers/transcription/.venv/bin/python` | Interpretador do worker |
| `FFMPEG_BIN` / `FFPROBE_BIN` | `ffmpeg` / `ffprobe` | Binários de mídia |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Endpoint do Ollama (opcional) |
| `OLLAMA_TIMEOUT_MS` | `180000` | Tempo máximo sem receber resposta do Ollama (inclui carregar o modelo) |
| `APP_PASSWORD` | vazio | Senha única de acesso (12+ caracteres). Vazio = login desligado, só permitido com `HOST` local |
| `SESSION_SECRET` | gerado | Segredo das sessões (32+); se vazio, é gerado em `STORAGE_DIR/.session-secret` (permissão 600) |
| `SESSION_TTL_HOURS` | `12` | Duração da sessão |
| `COOKIE_SECURE` | `false` | Marca o cookie como `Secure` (acesso por HTTPS) |
| `ALLOW_NONCOMMERCIAL_MODELS` | `true` | `false` bloqueia o NLLB-200 (CC-BY-NC) nas configurações, no processamento e no download |

As preferências de transcrição, tradução, legendas e desempenho são ajustadas
na tela **Configurações** e persistidas no banco.

## API REST

Todas as rotas ficam sob `/api` e aceitam somente conexões locais: o cabeçalho
`Host` precisa estar em `ALLOWED_HOSTS` e, em ações (`POST`, `PATCH`, `PUT`,
`DELETE`), um cabeçalho `Origin` precisa apontar para um desses hosts. Erros
seguem `{ error, message }` com 400 (validação), 404 (inexistente), 409
(conflito de estado, ex.: `already_queued`) ou 500 (`internal_error`). Com
`APP_PASSWORD`, toda rota exceto `/health` e `/auth/*` exige o cookie de sessão
(401 `unauthorized`; 429 `too_many_attempts` no login).

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/health` | Status do servidor |
| `GET` | `/auth/status` · `POST` `/auth/login` · `/auth/logout` | Sessão (login por senha única) |
| `POST` | `/uploads` | Importação multipart (um ou vários arquivos) |
| `GET` | `/projects` | Lista com busca, filtro de status e paginação |
| `GET` | `/projects/:id` | Projeto, segmentos e legendas disponíveis |
| `DELETE` | `/projects/:id` | Exclui um projeto e seus arquivos |
| `DELETE` | `/projects` | Exclusão em lote (`ids` ou `status`) |
| `POST` | `/projects/:id/process` | Enfileira o processamento |
| `POST` | `/projects/:id/cancel` | Cancela o processamento |
| `GET` | `/projects/:id/media` | Streaming da mídia com suporte a Range |
| `GET` | `/projects/:id/subtitles/:arquivo` | Download de SRT/VTT |
| `POST` | `/projects/:id/save` | Salva/sobrescreve o vídeo legendado |
| `POST` | `/projects/:id/open-folder` | Abre a pasta do projeto no gerenciador de arquivos |
| `PATCH` | `/segments/:id` | Edita texto, tempos ou status de revisão |
| `POST` | `/projects/:id/segments/batch` | Dividir, unir, duplicar, excluir, inserir, deslocar e substituir |
| `PUT` | `/projects/:id/style` | Atualiza o estilo da legenda |
| `GET` | `/queue` · `POST` `/queue/pause` · `/queue/resume` | Controle da fila (`lowMemory` indica jobs retidos por pouca memória) |
| `GET` / `PATCH` | `/settings` | Configurações da aplicação (`capabilities.allowNonCommercialModels`) |
| `GET` | `/videos` | Vídeos em legendagem e legendados existentes em disco |
| `GET` | `/projects/:id/video` | Baixa o vídeo legendado |
| `GET` | `/translation/status` | Tradutor padrão e se o Ollama responde e tem o modelo |
| `GET` | `/models` · `POST` `/models/download` | Modelos de IA |
| `GET` | `/system/info` | Diagnóstico de hardware e dependências (cache de 60 s; `?refresh=1` força) |

## Testes

```bash
npm test                    # Vitest: backend (domínio, rotas HTTP, fila) e frontend (componentes do editor, jsdom) — sem FFmpeg nem modelos
npm run test:integration    # E2E real: upload → transcrição → tradução → SRT → edição
npm run typecheck           # verificação de tipos (backend e frontend)
npm run lint                # Oxlint (TS/React); só erros falham
npm run lint:worker         # Ruff no worker Python (requer requirements-dev.txt no venv)
workers/transcription/.venv/bin/python -m pytest workers/transcription/tests
```

### Teste de integração

Executa o pipeline real (FFmpeg, Faster-Whisper e NLLB) sobre um clipe curto em
inglês e valida a detecção de idioma, a tradução, a ausência de sobreposição nos
timestamps, o streaming por Range, as operações de edição e o vídeo salvo. Requer
os modelos `small` e `nllb-200-distilled-600M` instalados e a mídia de teste, que
não é versionada:

```bash
npm run fixtures                           # baixa jfk.flac (openai/whisper), confere o SHA-256 e gera jfk.mp4
REQUIRE_E2E=1 npm run test:integration     # sem a fixture, falha em vez de ser pulado
```

O teste usa diretórios temporários (inclusive para `OUTPUT_DIR`) e não altera
`storage/` nem `Meus Projetos/`.

### Integração contínua

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) roda em PRs e em push na `main` e na `develop`:
`npm ci`, typecheck, lint (Oxlint), `npm test`, build, `npm audit --audit-level=high`,
Ruff, pytest e `pip-audit`. O E2E real continua local (exige modelos e FFmpeg com libass).

## Backup

```bash
npm run backup              # ./backups/subtitle-studio-AAAAMMDD-HHMMSS
```

Copia o banco (API de backup do SQLite, segura com o servidor rodando) e
`storage/projects/`. Modelos de IA, temporários e `Meus Projetos/` não entram.
Para restaurar, pare o servidor e copie `subtitle-studio.db` e `projects/` do
backup para `STORAGE_DIR`.

## Segurança e privacidade

- Servidor vinculado a `127.0.0.1`, com validação dos cabeçalhos `Host` e `Origin`
  (bloqueia DNS rebinding e ações disparadas por outros sites abertos no navegador)
- Login opcional por senha única (`APP_PASSWORD`): cookie de sessão assinado (HMAC),
  `HttpOnly` e `SameSite=Strict`; comparação em tempo constante; 5 senhas erradas
  bloqueiam o IP por 15 min; trocar a senha derruba todas as sessões
- **Falha fechada:** com `HOST` fora de `127.0.0.1`/`localhost` o servidor não inicia sem senha
- Cabeçalhos de segurança em todas as respostas (CSP só da própria origem,
  `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`)
- Idiomas validados por lista branca antes de virar nome de arquivo
- Modelos de IA baixados de commits fixos do Hugging Face
- Validação de extensão **e** do conteúdo real dos arquivos
- Proteção contra path traversal; nomes internos gerados por UUID
- FFmpeg e worker executados via `spawn` com argumentos fixos, sem shell
- Arquivos originais nunca são modificados; o upload cria uma cópia isolada
- Nenhum vídeo, áudio ou transcrição é enviado para serviços externos
- Logs técnicos separados das mensagens exibidas ao usuário

### Antes de disponibilizar como serviço

O que já está pronto: login, falha fechada, cabeçalhos, tradutor padrão com licença
comercial e imagem Docker. O que **ainda falta** (ver [roadmap](TECHNICAL_ROADMAP.md)):

1. **HTTPS:** publique só atrás de um proxy reverso com TLS (Caddy, Nginx, Traefik),
   com `COOKIE_SECURE=true` e o domínio em `ALLOWED_HOSTS`. Nunca exponha a porta 3000 direto.
2. **`ALLOW_NONCOMMERCIAL_MODELS=false`** e um modelo do Ollama com licença comercial
   (confira a licença de cada modelo; `qwen2.5:3b`, por exemplo, não é comercial).
3. **Contas individuais e isolamento entre clientes:** hoje há uma senha única e todos
   veem todos os projetos (AUTH-002).
4. **LGPD:** termos de uso, política de privacidade, retenção e exclusão de mídia (LGPD-001).
5. **Backups** agendados (`npm run backup`) e monitoramento.

## Estrutura do projeto

```
subtitle-studio/
├── apps/
│   ├── backend/            API REST (Fastify + TypeScript)
│   │   ├── src/
│   │   │   ├── config/     variáveis de ambiente
│   │   │   ├── database/   SQLite, migrações e repositórios
│   │   │   ├── modules/    uploads, projects, queue, media, subtitles,
│   │   │   │               transcription, translation, settings, system
│   │   │   ├── services/   execução segura de processos
│   │   │   └── utils/      caminhos seguros e erros
│   │   └── tests/          unitários e integração
│   └── frontend/           interface (React + Vite + Tailwind)
│       └── src/
│           ├── components/ player, editor, timeline e componentes comuns
│           ├── pages/      dashboard, importação, fila, projetos, editor,
│           │               modelos e configurações
│           └── services/   cliente da API
├── workers/transcription/  worker Python (Faster-Whisper + NLLB)
├── storage/                projetos, temporários, modelos, banco
├── scripts/                install, start, dev, doctor, fixtures e backup
├── docs/adr/               decisões de arquitetura
└── tests/fixtures/         mídia de teste
```

## Roadmap

| Fase | Escopo | Status |
|---|---|---|
| 1 | MVP: importação, transcrição, tradução, SRT/VTT | ✅ Concluída |
| 2 | Editor visual: player, timeline, edição e estilo | ✅ Concluída |
| 3 | Vídeo com legenda incorporada (burn-in) salvo em "Meus Projetos"; faixa selecionável (MKV) | Parcial — burn-in concluído |
| 4 | Processamento em lote avançado, controle de recursos e exportação em lote | Planejada |
| 5 | Glossário personalizado, diagnóstico ampliado e preparação para SaaS | Planejada |

## Licenças dos modelos

| Modelo | Licença | Observação |
|---|---|---|
| Whisper / Faster-Whisper | MIT | Uso livre |
| Qwen 2.5 7B Instruct (`qwen2.5:7b`, padrão do Ollama) | Apache 2.0 | Uso comercial permitido |
| Qwen 2.5 3B Instruct (`qwen2.5:3b`, padrão anterior) | Qwen Research License | Somente pesquisa / **não comercial** |
| NLLB-200 | CC-BY-NC 4.0 | Somente uso **não comercial**; bloqueável com `ALLOW_NONCOMMERCIAL_MODELS=false` |

Desde 2026-12-20 o tradutor padrão é o Ollama com `qwen2.5:7b` (~4,7 GB, precisa de
~8 GB de RAM livre). O NLLB continua disponível como opção explícita para uso não
comercial. Detalhes em [ADR 0003](docs/adr/0003-modelos-e-licenca.md) e
[ADR 0006](docs/adr/0006-acesso-e-licenca-para-servico.md).

## Documentação técnica

| Documento | Responde |
|---|---|
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | O que é e como funciona hoje (arquitetura, fluxos, dados) |
| [ENGINEERING_STANDARDS.md](ENGINEERING_STANDARDS.md) | Como desenvolver e manter (regras obrigatórias) |
| [TECHNICAL_ROADMAP.md](TECHNICAL_ROADMAP.md) | O que precisa evoluir, prioridades e itens concluídos |
| [docs/adr/](docs/adr) | Decisões de arquitetura |