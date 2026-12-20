# ADR 0006 — Login por senha única, falha fechada e tradutor padrão com licença comercial

**Data:** 2026-12-20 · **Status:** vigente

## Contexto
O uso começa interno (na própria máquina), mas o projeto precisa estar pronto para virar
serviço. Até aqui não havia autenticação (só bind em loopback + `Host`/`Origin`) e os dois
padrões de tradução tinham licença não comercial: NLLB-200 (CC-BY-NC 4.0) e o modelo do
Ollama `qwen2.5:3b` (Qwen Research License). Decisões do responsável: "só nesta máquina"
por enquanto, "senha única da equipe", "trocar o padrão já", implantação com Docker Compose.

## Decisão
- **Login opcional por senha única** (`APP_PASSWORD`, 12+ caracteres), em `modules/auth`:
  - token sem estado `v1.<expira>.<HMAC-SHA256>` num cookie `HttpOnly`, `SameSite=Strict`
    (`Secure` com `COOKIE_SECURE`); a chave do HMAC deriva de `SESSION_SECRET` **e** da
    senha, então trocar a senha invalida todas as sessões;
  - `SESSION_SECRET` vazio → gerado e guardado em `STORAGE_DIR/.session-secret` (600);
  - hook `onRequest` global, registrado depois da checagem de `Host`/`Origin`; públicos só
    `/api/health` e `/api/auth/*` (o frontend estático não contém dados);
  - comparação em tempo constante (hash SHA-256 + `timingSafeEqual`); 5 falhas por IP em
    15 min → 429 com `Retry-After` (limite em memória, suficiente para um processo).
- **Falha fechada:** `assertSafeBinding` impede iniciar com `HOST` fora de loopback sem senha.
- **Cabeçalhos de segurança** em toda resposta (CSP `'self'`, `frame-ancestors 'none'`,
  `nosniff`, `no-referrer`, COOP).
- **Tradutor padrão:** Ollama com `qwen2.5:7b` (Apache 2.0). O NLLB-200 continua como opção
  explícita, rotulada "só uso não comercial"; `ALLOW_NONCOMMERCIAL_MODELS=false` o bloqueia
  nas configurações, no processamento, no runner e no download do modelo.
- **Docker Compose:** imagem única multi-stage, usuário sem root, porta só em `127.0.0.1`,
  `APP_PASSWORD` obrigatória; Ollama em perfil opcional, sem porta publicada.

## Alternativas descartadas
- Sessões no banco: desnecessárias para uma senha única; o token assinado dispensa tabela.
- `@fastify/cookie`/`@fastify/rate-limit`: o uso é pequeno e coberto por ~120 linhas
  testadas; evita dependências novas.
- Manter NLLB como padrão: bloquearia o uso comercial sem o operador perceber.

## Consequências
- Sem o Ollama instalado, a tradução padrão falha; a interface avisa (Configurações e
  Novo projeto) e sugere `ollama pull` ou o NLLB (se permitido).
- Ainda **não** é multiusuário: todos com a senha veem todos os projetos. Oferecer como
  serviço para clientes distintos exige contas e isolamento (AUTH-002) e LGPD (LGPD-001).
- `qwen2.5:7b` precisa de ~8 GB de RAM livre e é mais lento que o NLLB em CPU.
