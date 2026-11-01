# ADR 0003 — Modelos padrão e licenciamento

## Decisão
- **Transcrição:** Faster-Whisper (licença MIT), modelo `small` por padrão neste
  hardware (i5-13420H, sem CUDA) com quantização INT8; `tiny/base/medium/large-v3`
  disponíveis. Vídeos longos são tratados pelo mecanismo interno de janelas
  deslizantes + VAD (Silero) do faster-whisper, que avança pelo último timestamp
  completo sem cortar palavras — não há corte manual adicional.
- **Tradução:** NLLB-200-distilled-600M em CTranslate2 INT8, pré-convertido
  (`JustFrederik/nllb-200-distilled-600M-ct2-int8`), tokenização via SentencePiece
  — sem dependência de PyTorch.

## Ressalva importante
NLLB-200 é **CC-BY-NC 4.0**: ótimo para uso pessoal/local, mas **não pode ser
usado comercialmente** na futura versão SaaS. A interface `TranslationProvider`
permite plugar M2M100 (MIT), MADLAD-400 (Apache-2.0) ou APIs externas sem mudar o
resto do sistema.

## Outras notas
- NLLB possui apenas `por_Latn` (sem distinção PT-BR/PT-PT). O provedor Ollama
  permite exigir explicitamente português brasileiro no prompt.
- `av` fixado em 18.1.0: `av>=19` removeu o argumento `metadata_errors` exigido
  pelo faster-whisper 1.2.1.
