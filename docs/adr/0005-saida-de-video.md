# ADR 0005 — Salvamento do vídeo legendado em "Meus Projetos"

## Decisão
- Após o processamento, um job `export` na mesma fila renderiza o vídeo com a
  legenda **queimada** (libass via filtro `ass` do FFmpeg) em
  `OUTPUT_DIR/<nome do vídeo>/` (padrão: `Meus Projetos/` na raiz).
- O estilo da legenda é gerado como arquivo **ASS** a partir do `subtitle_style`
  do projeto (cores em &HAABBGGRR, BorderStyle 3 para fundo, alinhamento por
  posição), escrito como `burn.ass` dentro da pasta interna do projeto e
  referenciado por nome relativo (`cwd` do processo) — evita problemas de escape
  de caminho no filtro do FFmpeg.
- A escrita é **atômica**: renderiza para `.<nome>.tmp.mp4` e só então renomeia,
  sobrescrevendo a versão anterior. "Salvar vídeo" re-enfileira o mesmo job.
- `unsaved_changes` marca edições feitas após o último salvamento; ela é zerada
  no início do render e religada por qualquer edição durante ele.
- Pastas são identificadas por um arquivo-marcador `.subtitle-studio` com o id do
  projeto; colisões de nome recebem ` (2)`, ` (3)`, etc.
- Áudio: copiado sem recodificar quando o codec é compatível com MP4
  (`-c:a copy`), senão AAC 192k.
- Excluir o projeto **não** apaga a pasta de saída (é o entregável do usuário).
- Projetos só de áudio salvam apenas os arquivos de legenda.
