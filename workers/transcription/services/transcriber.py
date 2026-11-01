"""Transcrição com Faster-Whisper (CTranslate2).

Vídeos longos: o Faster-Whisper processa o áudio em janelas deslizantes de 30s,
avançando pelo último timestamp completo (sem cortar palavras) e, com
`condition_on_previous_text`, mantém o contexto entre janelas. O VAD (Silero)
remove trechos sem fala antes da decodificação e os timestamps são remapeados
para a linha do tempo original. Por isso não fazemos um corte manual adicional.
"""

from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Callable

from adapters.protocol import WorkerError, log
from services.hardware import default_threads, resolve_device
from services.models import WHISPER_MODELS, is_installed, whisper_dir

LOW_CONFIDENCE_THRESHOLD = 0.55


def _normalize(text: str) -> str:
    return re.sub(r"[^\w]+", " ", text.lower()).strip()


def segment_confidence(words: list[dict], avg_logprob: float) -> float:
    if words:
        return sum(w["probability"] for w in words) / len(words)
    return math.exp(max(-10.0, min(0.0, avg_logprob)))


def deduplicate(segments: list[dict]) -> list[dict]:
    """Remove repetições consecutivas (alucinação típica do Whisper)."""
    result: list[dict] = []
    for seg in segments:
        norm = _normalize(seg["text"])
        if not norm:
            continue
        if result:
            prev = result[-1]
            if _normalize(prev["text"]) == norm and seg["start"] - prev["end"] < 2.0:
                prev["end"] = max(prev["end"], seg["end"])
                continue
        result.append(seg)
    return result


def transcribe(params: dict, models_dir: Path, progress: Callable[..., None]) -> dict:
    from faster_whisper import WhisperModel

    audio_path = Path(params["audio_path"])
    if not audio_path.is_file():
        raise WorkerError("file_not_found", "Arquivo de áudio não encontrado")

    model_name = params.get("model", "small")
    if model_name not in WHISPER_MODELS:
        raise WorkerError("unknown_model", f"Modelo desconhecido: {model_name}")
    model_path = whisper_dir(models_dir, model_name)
    if not is_installed(model_path):
        raise WorkerError("model_not_installed", f"O modelo '{model_name}' não está instalado. Baixe-o em Modelos de IA.")

    device, compute_type = resolve_device(params.get("device"), params.get("compute_type"))
    threads = int(params.get("threads") or default_threads())
    language = params.get("language") or None
    if language == "auto":
        language = None

    progress(0.0, "Carregando modelo", force=True)
    log(f"model={model_name} device={device} compute={compute_type} threads={threads} lang={language or 'auto'}")
    try:
        model = WhisperModel(str(model_path), device=device, compute_type=compute_type, cpu_threads=threads)
    except Exception as exc:  # noqa: BLE001
        raise WorkerError("model_load_failed", f"Falha ao carregar o modelo: {exc}") from exc

    segments_iter, info = model.transcribe(
        str(audio_path),
        language=language,
        task="transcribe",
        beam_size=int(params.get("beam_size", 5)),
        vad_filter=bool(params.get("vad", True)),
        vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 300},
        word_timestamps=True,
        condition_on_previous_text=bool(params.get("condition_on_previous_text", True)),
        hallucination_silence_threshold=2.0,
    )
    duration = float(info.duration or 0.0)
    progress(0.02, f"Idioma detectado: {info.language}", force=True)

    raw: list[dict] = []
    for seg in segments_iter:
        words = [
            {"start": round(float(w.start), 3), "end": round(float(w.end), 3),
             "word": str(w.word), "probability": round(float(w.probability), 4)}
            for w in (seg.words or [])
        ]
        text = seg.text.strip()
        confidence = float(segment_confidence(words, float(seg.avg_logprob)))
        raw.append({
            "start": round(float(seg.start), 3),
            "end": round(float(seg.end), 3),
            "text": text,
            "words": words,
            "confidence": round(confidence, 4),
            "low_confidence": bool(confidence < LOW_CONFIDENCE_THRESHOLD),
            "no_speech_prob": round(float(seg.no_speech_prob), 4),
        })
        if duration > 0:
            progress(0.02 + 0.98 * min(1.0, seg.end / duration), "Transcrevendo")

    segments = deduplicate(raw)
    progress(1.0, "Transcrição concluída", force=True)
    return {
        "language": info.language,
        "language_probability": round(float(info.language_probability), 4),
        "duration": duration,
        "model": model_name,
        "device": device,
        "compute_type": compute_type,
        "segments": segments,
    }
