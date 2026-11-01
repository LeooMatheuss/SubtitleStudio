# ADR 0002 — Segmentação por palavras e tradução por frases

## Contexto
O Whisper devolve segmentos irregulares (às vezes cortando frases no meio).
Traduzir cada segmento isoladamente produz PT-BR artificial; traduzir o texto todo
de uma vez perde a sincronização.

## Decisão
1. **Segmentação de origem:** cada segmento do Whisper é dividido em *cues* usando
   timestamps por palavra, respeitando limite de caracteres/duração e preferindo
   quebras em pontuação. Os timestamps nunca são inventados — vêm das palavras.
2. **Tradução contextual:** cues consecutivos são agrupados em *frases* (até
   pontuação final / limite de tamanho) e a frase inteira é traduzida; depois o
   texto traduzido é **redistribuído proporcionalmente** pelos cues da frase.
   Assim o contexto é preservado sem alterar a linha do tempo.
3. **Pós-processamento:** ajuste de tempo só estica o fim das legendas (duração
   mínima, CPS máximo) quando há espaço até o próximo cue; nunca antecipa o início,
   que acompanha a fala.
4. **Linhas:** quebra em até N linhas equilibradas preferindo pontuação.

## Alternativas rejeitadas
- Traduzir cue a cue: perde contexto entre cortes do Whisper.
- Retimificar por proporcionalidade de áudio: complexo e menos fiel.

## Consequências
A tradução pode ficar levemente desalinhada dentro de uma frase muito longa
(compensada pela redistribuição proporcional + ajuste de duração). O provedor
Ollama trabalha com janelas numeradas de cues + contexto antes/depois, o que
tende a preservar melhor o ritmo fala-a-fala.
