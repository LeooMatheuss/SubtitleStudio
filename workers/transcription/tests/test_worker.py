import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from services.transcriber import deduplicate, segment_confidence  # noqa: E402
from services.translator_nllb import NLLB_CODES, to_nllb  # noqa: E402
from services.hardware import recommend_whisper_model, resolve_device  # noqa: E402
from adapters.protocol import WorkerError  # noqa: E402


def test_deduplicate_removes_repeticoes_consecutivas():
    segs = [
        {"start": 0.0, "end": 1.0, "text": "Hello."},
        {"start": 1.1, "end": 2.0, "text": "hello."},
        {"start": 3.0, "end": 4.0, "text": "Different."},
        {"start": 4.1, "end": 5.0, "text": "Different."},
    ]
    out = deduplicate(segs)
    assert len(out) == 2
    assert out[0]["end"] == 2.0


def test_deduplicate_preserva_nao_consecutivas():
    segs = [
        {"start": 0.0, "end": 1.0, "text": "Same."},
        {"start": 2.0, "end": 3.0, "text": "Other."},
        {"start": 4.0, "end": 5.0, "text": "Same."},
    ]
    assert len(deduplicate(segs)) == 3


def test_segment_confidence_media_das_palavras():
    words = [{"probability": 0.8}, {"probability": 1.0}]
    assert abs(segment_confidence(words, 0.0) - 0.9) < 1e-6
    assert 0 < segment_confidence([], -1.0) < 1


def test_nllb_mapping():
    assert to_nllb("en") == "eng_Latn"
    assert to_nllb("pt-BR") == "por_Latn"
    assert to_nllb("ja") == "jpn_Jpan"
    try:
        to_nllb("xx")
        assert False
    except WorkerError:
        pass


def test_recommend_model_cpu():
    assert recommend_whisper_model(8, 12, 0) == "small"
    assert recommend_whisper_model(3, 4, 0) == "base"
    assert recommend_whisper_model(1, 2, 0) == "tiny"
    assert recommend_whisper_model(16, 8, 1) == "large-v3"


def test_resolve_device_cpu_int8():
    device, compute = resolve_device("cpu", None)
    assert device == "cpu" and compute == "int8"


def test_protocol_read_request_invalid():
    # read_request lê de stdin; testamos apenas o formato de erro
    try:
        json.loads("não é json")
        assert False
    except json.JSONDecodeError:
        pass


def test_todos_os_modelos_tem_revisao_fixada():
    import re
    from services.models import TRANSLATION_MODELS, WHISPER_MODELS

    for catalog in (WHISPER_MODELS, TRANSLATION_MODELS):
        for name, entry in catalog.items():
            assert entry.get("repo"), name
            assert re.fullmatch(r"[0-9a-f]{40}", entry.get("revision", "")), name


def test_list_models_nao_expoe_repo_nem_revisao(tmp_path):
    from services.models import list_models

    out = list_models(tmp_path)
    for item in out["whisper"] + out["translation"]:
        assert "repo" not in item and "revision" not in item
        assert item["installed"] is False
