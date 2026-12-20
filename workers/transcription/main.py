"""Ponto de entrada do worker de IA do Subtitle Studio.

Uso (feito pelo backend, nunca com entrada arbitrária do usuário):
    echo '{"task": "system_info", "models_dir": "..."}' | python main.py
"""

from __future__ import annotations

import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from adapters.protocol import (
    ProgressReporter,
    WorkerError,
    emit_error,
    emit_result,
    log,
    read_request,
)


def run(request: dict) -> object:
    task = request["task"]
    params = request.get("params") or {}
    models_dir = Path(request.get("models_dir") or Path(__file__).resolve().parents[2] / "storage" / "models")
    progress = ProgressReporter()

    if task == "system_info":
        from services.hardware import system_info
        from services.models import list_models

        info = system_info()
        info["models"] = list_models(models_dir)
        return info
    if task == "list_models":
        from services.models import list_models

        return list_models(models_dir)
    if task == "download_model":
        from services.models import download_model

        return download_model(models_dir, params["kind"], params["id"], progress)
    if task == "transcribe":
        from services.transcriber import transcribe

        return transcribe(params, models_dir, progress)
    if task == "translate":
        from services.translator_nllb import translate

        return translate(params, models_dir, progress)
    raise WorkerError("unknown_task", f"Tarefa desconhecida: {task}")


def main() -> int:
    try:
        emit_result(run(read_request()))
        return 0
    except WorkerError as exc:
        emit_error(exc.code, exc.message)
        return 2
    except KeyError as exc:
        emit_error("invalid_request", f"Parâmetro ausente: {exc}")
        return 2
    except Exception as exc:  # noqa: BLE001
        log(traceback.format_exc())
        emit_error("internal_error", f"Erro interno do worker: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
