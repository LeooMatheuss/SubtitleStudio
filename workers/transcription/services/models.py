"""Catálogo e gerenciamento dos modelos de IA armazenados localmente."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

from adapters.protocol import WorkerError

# Cada modelo é baixado de um commit FIXO do Hugging Face (SEC-003): uma alteração ou
# comprometimento do repositório não muda silenciosamente o modelo carregado.
# Para atualizar: conferir o novo commit no Hub, trocar o SHA aqui e testar o pipeline.
WHISPER_MODELS: dict[str, dict] = {
    "tiny": {"label": "Tiny", "size_mb": 75, "description": "Processamento muito rápido, menor precisão.",
             "repo": "Systran/faster-whisper-tiny", "revision": "d90ca5fe260221311c53c58e660288d3deb8d356"},
    "base": {"label": "Base", "size_mb": 145, "description": "Equilíbrio entre velocidade e qualidade.",
             "repo": "Systran/faster-whisper-base", "revision": "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66"},
    "small": {"label": "Small", "size_mb": 485, "description": "Boa opção para processamento local em CPU.",
              "repo": "Systran/faster-whisper-small", "revision": "536b0662742c02347bc0e980a01041f333bce120"},
    "medium": {"label": "Medium", "size_mb": 1530, "description": "Maior qualidade, maior consumo de recursos.",
               "repo": "Systran/faster-whisper-medium", "revision": "08e178d48790749d25932bbc082711ddcfdfbc4f"},
    "large-v3": {"label": "Large-v3", "size_mb": 3090, "description": "Máxima qualidade; recomendado com GPU.",
                 "repo": "Systran/faster-whisper-large-v3", "revision": "edaa852ec7e145841d8ffdb056a99866b5f0a478"},
}

TRANSLATION_MODELS: dict[str, dict] = {
    "nllb-200-distilled-600M": {
        "label": "NLLB-200 600M (int8)",
        "repo": "JustFrederik/nllb-200-distilled-600M-ct2-int8",
        "revision": "302d78f00e6fdb50a1064059df7c392b735e9d05",
        "size_mb": 630,
        "description": "Tradução multilíngue offline (200 idiomas). Licença CC-BY-NC 4.0.",
        "license": "CC-BY-NC-4.0",
    },
}

_INTERNAL_KEYS = {"repo", "revision"}


def whisper_dir(models_dir: Path, name: str) -> Path:
    return models_dir / "whisper" / name


def translation_dir(models_dir: Path, name: str) -> Path:
    return models_dir / "translation" / name


def is_installed(path: Path) -> bool:
    return (path / "model.bin").is_file()


def _public(entry: dict) -> dict:
    return {k: v for k, v in entry.items() if k not in _INTERNAL_KEYS}


def list_models(models_dir: Path) -> dict:
    return {
        "whisper": [
            {"id": k, **_public(v), "installed": is_installed(whisper_dir(models_dir, k))}
            for k, v in WHISPER_MODELS.items()
        ],
        "translation": [
            {"id": k, **_public(v), "installed": is_installed(translation_dir(models_dir, k))}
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
        repo = WHISPER_MODELS[name]["repo"]
        revision = WHISPER_MODELS[name]["revision"]
        target = whisper_dir(models_dir, name)
        expected_mb = WHISPER_MODELS[name]["size_mb"]
        patterns = ["config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.*"]
    elif kind == "translation":
        if name not in TRANSLATION_MODELS:
            raise WorkerError("unknown_model", f"Modelo de tradução desconhecido: {name}")
        repo = TRANSLATION_MODELS[name]["repo"]
        revision = TRANSLATION_MODELS[name]["revision"]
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
        snapshot_download(repo_id=repo, revision=revision, local_dir=str(target), allow_patterns=patterns)
    except Exception as exc:  # noqa: BLE001 - erro de rede/HF repassado ao usuário
        raise WorkerError("download_failed", f"Falha ao baixar o modelo {name}: {exc}") from exc
    finally:
        done.set()
    if not is_installed(target):
        raise WorkerError("download_failed", f"Download do modelo {name} incompleto")
    progress(1.0, "Concluído")
    return {"kind": kind, "id": name, "path": str(target)}
