import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import type { Segment, SubtitleStyle } from '../../types';
import { formatDuration } from '../../hooks';

export interface PlayerHandle {
  seekTo(ms: number): void;
  currentTimeMs(): number;
  play(): void;
  pause(): void;
  toggle(): void;
}

interface Props {
  src: string;
  hasVideo: boolean;
  segments: Segment[];
  style: SubtitleStyle;
  showOriginal: boolean;
  onTimeUpdate?: (ms: number) => void;
  onDuration?: (sec: number) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function activeSegment(segments: Segment[], ms: number): Segment | null {
  for (const s of segments) {
    if (ms >= s.startMs && ms <= s.endMs) return s;
  }
  return null;
}

export function overlayCss(style: SubtitleStyle, hasVideo: boolean): React.CSSProperties {
  const base: React.CSSProperties = {
    fontFamily: `"${style.fontFamily}", sans-serif`,
    // Mesma proporção do vídeo exportado: px a 1080p → % da largura do quadro 16:9 (cqw).
    fontSize: `${((style.fontSize / 1920) * 100).toFixed(3)}cqw`,
    color: style.color,
    fontWeight: style.bold ? 700 : 500,
    textAlign: 'center',
    lineHeight: 1.25,
    padding: style.background ? '0.15em 0.45em' : 0,
    background: style.background ? `rgba(0,0,0,${style.bgOpacity})` : 'transparent',
    borderRadius: style.background ? 4 : 0,
    whiteSpace: 'pre-line',
  };
  const shadows: string[] = [];
  if (style.outline) {
    const c = style.outlineColor;
    shadows.push(`-1px -1px 0 ${c}`, `1px -1px 0 ${c}`, `-1px 1px 0 ${c}`, `1px 1px 0 ${c}`, `0 0 4px ${c}`);
  }
  if (style.shadow) shadows.push('0 2px 6px rgba(0,0,0,0.8)');
  if (shadows.length) base.textShadow = shadows.join(', ');
  if (!hasVideo) base.fontSize = '15px';
  return base;
}

const positionCss = (p: SubtitleStyle['position']): React.CSSProperties =>
  p === 'top'
    ? { top: '7%' }
    : p === 'center'
      ? { top: '50%', transform: 'translateY(-50%)' }
      : { bottom: '7%' };

export const VideoPlayer = forwardRef<PlayerHandle, Props>(function VideoPlayer(
  { src, hasVideo, segments, style, showOriginal, onTimeUpdate, onDuration }, ref,
) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);

  const media = useCallback(() => mediaRef.current!, []);
  const seekBy = (deltaMs: number) => { media().currentTime = Math.max(0, media().currentTime + deltaMs / 1000); };

  useImperativeHandle(ref, () => ({
    seekTo: (ms) => { media().currentTime = ms / 1000; },
    currentTimeMs: () => Math.round(media().currentTime * 1000),
    play: () => void media().play(),
    pause: () => media().pause(),
    toggle: () => {
      if (media().paused) void media().play();
      else media().pause();
    },
  }), [media]);

  const onTime = useCallback(() => {
    const ms = Math.round(media().currentTime * 1000);
    setTimeMs(ms);
    onTimeUpdate?.(ms);
  }, [media, onTimeUpdate]);

  const seg = activeSegment(segments, timeMs);
  const overlayText = seg ? (showOriginal ? seg.sourceText : seg.translatedText || seg.sourceText) : '';

  const controls = (
    <div className="flex items-center gap-2 rounded-b-xl border-t border-line-soft bg-surface-1 px-3 py-2">
      <button onClick={() => (playing ? media().pause() : void media().play())} className="text-zinc-300 hover:text-accent" title="Reproduzir/pausar (Espaço)">
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <button onClick={() => seekBy(-5000)} className="text-zinc-400 hover:text-accent" title="Voltar 5s (←)"><RotateCcw size={16} /></button>
      <button onClick={() => seekBy(5000)} className="text-zinc-400 hover:text-accent" title="Avançar 5s (→)"><RotateCw size={16} /></button>
      <span className="w-28 text-center font-mono text-[11px] text-zinc-500">
        {formatDuration(timeMs / 1000)} / {formatDuration(duration)}
      </span>
      <input
        type="range" min={0} max={Math.max(1, duration * 1000)} value={timeMs}
        onChange={(e) => { media().currentTime = Number(e.target.value) / 1000; }}
        className="min-w-0 flex-1 accent-accent" aria-label="Posição"
      />
      <button
        onClick={() => { setMuted(!muted); media().muted = !muted; }}
        className="text-zinc-400 hover:text-accent" title="Volume"
      >
        {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
      <input
        type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume}
        onChange={(e) => { const v = Number(e.target.value); setVolume(v); media().volume = v; setMuted(false); media().muted = false; }}
        className="w-16 accent-accent" aria-label="Volume"
      />
      <select
        value={speed}
        onChange={(e) => { const v = Number(e.target.value); setSpeed(v); media().playbackRate = v; }}
        className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] text-zinc-300"
        title="Velocidade"
      >
        {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
    </div>
  );

  if (!hasVideo) {
    return (
      <div className="rounded-xl border border-line-soft bg-surface-1">
        <audio ref={(el) => { mediaRef.current = el; }} src={src} preload="metadata"
          onTimeUpdate={onTime} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => { const d = (e.target as HTMLAudioElement).duration; setDuration(d); onDuration?.(d); }}
        />
        <div className="px-4 py-8 text-center">
          {overlayText
            ? <span style={overlayCss(style, false)}>{overlayText}</span>
            : <span className="text-sm text-zinc-600">{playing ? '—' : 'Prévia da legenda aparece aqui'}</span>}
        </div>
        {controls}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line-soft bg-black">
      <div className="relative" style={{ containerType: 'inline-size' }}>
        <video
          ref={(el) => { mediaRef.current = el; }}
          src={src}
          preload="metadata"
          className="block aspect-video w-full bg-black"
          onTimeUpdate={onTime}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => { const d = (e.target as HTMLVideoElement).duration; setDuration(d); onDuration?.(d); }}
          onClick={() => (playing ? media().pause() : void media().play())}
        />
        {overlayText && (
          <div data-testid="subtitle-overlay" className="pointer-events-none absolute inset-x-[6%] flex justify-center" style={positionCss(style.position)}>
            <span style={overlayCss(style, true)}>{overlayText}</span>
          </div>
        )}
      </div>
      {controls}
    </div>
  );
});
