"""Detecção de hardware e escolha automática de dispositivo/modelo."""

from __future__ import annotations

import os
import platform


def cuda_device_count() -> int:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count()
    except Exception:  # noqa: BLE001
        return 0


def resolve_device(device: str | None, compute_type: str | None) -> tuple[str, str]:
    """Retorna (device, compute_type). CPU usa INT8 por padrão; GPU usa float16."""
    device = (device or "auto").lower()
    if device == "auto":
        device = "cuda" if cuda_device_count() > 0 else "cpu"
    if not compute_type or compute_type == "auto":
        compute_type = "float16" if device == "cuda" else "int8"
    return device, compute_type


def default_threads() -> int:
    # Deixa núcleos livres para manter o sistema responsivo.
    cpus = os.cpu_count() or 2
    return max(1, min(8, cpus - 2))


def recommend_whisper_model(ram_available_gb: float, cpu_count: int, cuda: int) -> str:
    if cuda > 0:
        return "large-v3" if ram_available_gb >= 8 else "medium"
    if ram_available_gb >= 4 and cpu_count >= 8:
        return "small"
    if ram_available_gb >= 2:
        return "base"
    return "tiny"


def system_info() -> dict:
    import psutil

    vm = psutil.virtual_memory()
    cuda = cuda_device_count()
    cpu_count = os.cpu_count() or 1
    info: dict = {
        "platform": platform.platform(),
        "python": platform.python_version(),
        "cpu": {
            "model": _cpu_model(),
            "logical_cores": cpu_count,
            "physical_cores": psutil.cpu_count(logical=False),
            "usage_percent": psutil.cpu_percent(interval=0.3),
        },
        "memory": {"total_bytes": vm.total, "available_bytes": vm.available, "percent": vm.percent},
        "gpu": {"cuda_devices": cuda},
        "default_threads": default_threads(),
        "recommended_model": recommend_whisper_model(vm.available / 1024**3, cpu_count, cuda),
        "packages": {},
    }
    for pkg in ("faster_whisper", "ctranslate2", "sentencepiece", "huggingface_hub"):
        try:
            mod = __import__(pkg)
            info["packages"][pkg] = getattr(mod, "__version__", "instalado")
        except Exception:  # noqa: BLE001
            info["packages"][pkg] = None
    return info


def _cpu_model() -> str:
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as f:
            for line in f:
                if line.startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "desconhecido"
