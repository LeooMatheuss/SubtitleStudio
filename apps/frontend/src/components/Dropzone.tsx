import { useCallback, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';

const ACCEPT = '.mp4,.mkv,.mov,.avi,.webm,.m4v,.mp3,.wav,.m4a,.aac,.flac,.ogg';

export function Dropzone({ onFiles, disabled }: { onFiles: (files: File[]) => void; disabled?: boolean }) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handle = useCallback((list: FileList | null) => {
    if (!list?.length) return;
    onFiles([...list]);
  }, [onFiles]);

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) handle(e.dataTransfer.files);
      }}
      onClick={() => !disabled && inputRef.current?.click()}
      className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
        over ? 'border-accent bg-accent/10' : 'border-line hover:border-zinc-500 bg-surface-1'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <UploadCloud size={40} className={over ? 'text-accent' : 'text-zinc-500'} />
      <div>
        <p className="text-sm font-medium text-zinc-200">Arraste vídeos ou áudios aqui</p>
        <p className="mt-1 text-xs text-zinc-500">
          MP4, MKV, MOV, AVI, WEBM, M4V ou MP3, WAV, M4A, AAC, FLAC, OGG — até 100 por lote
        </p>
      </div>
      <span className="rounded-lg bg-surface-3 px-4 py-2 text-xs font-medium text-zinc-300">ou clique para selecionar</span>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ''; }}
      />
    </div>
  );
}
