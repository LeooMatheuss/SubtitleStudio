# ADR 0001 — Worker de IA como subprocesso Python com protocolo JSON

## Contexto
A transcrição (Faster-Whisper) e a tradução (NLLB via CTranslate2) rodam em Python,
enquanto a API é Node.js. Precisávamos de isolamento de processo (modelos consomem
RAM), cancelamento confiável e uma interface estável para futura extração para
outro serviço (SaaS).

## Decisão
O backend executa `python main.py` por tarefa, enviando UMA requisição JSON por
stdin e recebendo eventos JSON Lines por stdout (`progress`, `result`, `error`).
Logs vão para stderr. O processo é criado com `spawn` e lista de argumentos fixa —
nunca via shell — e é morto com SIGKILL quando a tarefa é cancelada.

## Consequências
+ Sem servidor RPC/HTTP extra; cancelamento e isolamento de memória de graça.
+ O protocolo permite trocar o worker por um serviço HTTP no futuro (adapter).
− O modelo é recarregado a cada tarefa (~3-6s em CPU para `small`); aceitável no
  MVP e evita vazamento de memória entre jobs. Se necessário, pode-se manter um
  worker residente depois.
