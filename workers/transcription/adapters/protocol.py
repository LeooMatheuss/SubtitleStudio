"""Protocolo de comunicação com o backend.

O backend envia UMA requisição JSON pelo stdin e o worker responde com eventos
JSON Lines no stdout. Logs técnicos vão para o stderr.

Eventos:
  {"event": "progress", "progress": 0.0-1.0, "message": "..."}
  {"event": "result", "data": {...}}
  {"event": "error", "code": "...", "message": "..."}
"""

from __future__ import annotations

import json
import sys
import time
from typing import Any


class WorkerError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _emit(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def log(message: str) -> None:
    sys.stderr.write(f"[worker] {message}\n")
    sys.stderr.flush()


def emit_result(data: Any) -> None:
    _emit({"event": "result", "data": data})


def emit_error(code: str, message: str) -> None:
    _emit({"event": "error", "code": code, "message": message})


class ProgressReporter:
    """Emite progresso com limitação de frequência para não inundar o backend."""

    def __init__(self, min_interval: float = 0.5):
        self._min_interval = min_interval
        self._last = 0.0
        self._last_value = -1.0

    def __call__(self, progress: float, message: str = "", force: bool = False) -> None:
        progress = max(0.0, min(1.0, progress))
        now = time.monotonic()
        if not force and (now - self._last) < self._min_interval and progress < 1.0:
            return
        if not force and progress == self._last_value:
            return
        self._last = now
        self._last_value = progress
        _emit({"event": "progress", "progress": round(progress, 4), "message": message})


def read_request() -> dict[str, Any]:
    raw = sys.stdin.read()
    try:
        request = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise WorkerError("invalid_request", f"JSON inválido: {exc}") from exc
    if not isinstance(request, dict) or "task" not in request:
        raise WorkerError("invalid_request", "Requisição sem campo 'task'")
    return request
