"""Catálogo e gerenciamento dos modelos de IA armazenados localmente."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

from adapters.protocol import WorkerError

WHISPER_MODELS: dict[str, dict] = {
    "tiny": {"label": "Tiny", "size_mb": 75, "description": "Processamento muito rápido, menor precisão."},
    "base": {"label": "Base", "size_mb": 145, "description": "Equilíbrio entre velocidade e qualidade."},
    "small": {"label": "Small", "size_mb": 485, "description": "Boa opção para processamento local em CPU."},
    "medium": {"label": "Medium", "size_mb": 1530, "description": "Maior qualidade, maior consumo de recursos."},
    "large-v3": {"label": "Large-v3", "size_mb": 3090, "description": "Máxima qualidade; recomendado com GPU."},
}

TRANSLATION_MODELS: dict[str, dict] = {
    "nllb-200-distilled-600M": {
        "label": "NLLB-200 600M (int8)",
        "repo": "JustFrederik/nllb-200-distilled-600M-ct2-int8",
        "size_mb": 630,
        "description": "Tradução multilíngue offline (200 idiomas). Licença CC-BY-NC 4.0.",
        "license": "CC-BY-NC-4.0",
    },
}


def whisper_dir(models_dir: Path, name: str) -> Path:
    return models_dir / "whisper" / name


def translation_dir(models_dir: Path, name: str) -> Path:
    return models_dir / "translation" / name


def is_installed(path: Path) -> bool:
    return (path / "model.bin").is_file()


def list_models(models_dir: Path) -> dict:
    return {
        "whisper": [
            {"id": k, **v, "installed": is_installed(whisper_dir(models_dir, k))}
            for k, v in WHISPER_MODELS.items()
        ],
        "translation": [
            {"id": k, **{kk: vv for kk, vv in v.items() if kk != "repo"},
             "installed": is_installed(translation_dir(models_dir, k))}
            for k, v in TRANSLATION_MODELS.items()
        ],
    }


def _dir_size(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += (Path(root) / f).stat().st_size
            except OSError:
                pass
    return total


def download_model(models_dir: Path, kind: str, name: str, progress: Callable[[float, str], None]) -> dict:
    from huggingface_hub import snapshot_download
    import threading

    if kind == "whisper":
        if name not in WHISPER_MODELS:
            raise WorkerError("unknown_model", f"Modelo Whisper desconhecido: {name}")
        repo = f"Systran/faster-whisper-{name}"
        target = whisper_dir(models_dir, name)
        expected_mb = WHISPER_MODELS[name]["size_mb"]
        patterns = ["config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.*"]
    elif kind == "translation":
        if name not in TRANSLATION_MODELS:
            raise WorkerError("unknown_model", f"Modelo de tradução desconhecido: {name}")
        repo = TRANSLATION_MODELS[name]["repo"]
        target = translation_dir(models_dir, name)
        expected_mb = TRANSLATION_MODELS[name]["size_mb"]
        patterns = ["*.json", "model.bin", "*.model", "*.txt"]
    else:
        raise WorkerError("invalid_request", f"Tipo de modelo inválido: {kind}")

    target.mkdir(parents=True, exist_ok=True)
    done = threading.Event()

    def watch() -> None:
        expected = expected_mb * 1024 * 1024
        while not done.wait(1.0):
            progress(min(0.99, _dir_size(target) / expected), "Baixando modelo")

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        snapshot_download(repo_id=repo, local_dir=str(target), allow_patterns=patterns)
    except Exception as exc:  # noqa: BLE001 - erro de rede/HF repassado ao usuário
        raise WorkerError("download_failed", f"Falha ao baixar o modelo {name}: {exc}") from exc
    finally:
        done.set()
    if not is_installed(target):
        raise WorkerError("download_failed", f"Download do modelo {name} incompleto")
    progress(1.0, "Concluído")
    return {"kind": kind, "id": name, "path": str(target)}
