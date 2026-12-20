"""Tradução local com NLLB-200 (CTranslate2 + SentencePiece), sem PyTorch."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from adapters.protocol import WorkerError, log
from services.hardware import default_threads, resolve_device
from services.models import TRANSLATION_MODELS, is_installed, translation_dir

# Códigos ISO 639-1 (Whisper) -> códigos FLORES-200 (NLLB)
NLLB_CODES: dict[str, str] = {
    "en": "eng_Latn", "es": "spa_Latn", "fr": "fra_Latn", "de": "deu_Latn", "it": "ita_Latn",
    "pt": "por_Latn", "pt-BR": "por_Latn", "ja": "jpn_Jpan", "ko": "kor_Hang", "zh": "zho_Hans",
    "ru": "rus_Cyrl", "nl": "nld_Latn", "pl": "pol_Latn", "tr": "tur_Latn", "ar": "arb_Arab",
    "hi": "hin_Deva", "sv": "swe_Latn", "da": "dan_Latn", "fi": "fin_Latn", "no": "nob_Latn",
    "nb": "nob_Latn", "cs": "ces_Latn", "uk": "ukr_Cyrl", "el": "ell_Grek", "he": "heb_Hebr",
    "hu": "hun_Latn", "ro": "ron_Latn", "id": "ind_Latn", "ms": "zsm_Latn", "vi": "vie_Latn",
    "th": "tha_Thai", "ca": "cat_Latn", "gl": "glg_Latn", "eu": "eus_Latn", "bg": "bul_Cyrl",
    "hr": "hrv_Latn", "sr": "srp_Cyrl", "sk": "slk_Latn", "sl": "slv_Latn", "lt": "lit_Latn",
    "lv": "lvs_Latn", "et": "est_Latn", "fa": "pes_Arab", "ur": "urd_Arab", "bn": "ben_Beng",
    "ta": "tam_Taml", "te": "tel_Telu", "tl": "tgl_Latn", "sw": "swh_Latn", "af": "afr_Latn",
}


def to_nllb(code: str) -> str:
    if code in NLLB_CODES:
        return NLLB_CODES[code]
    base = code.split("-")[0]
    if base in NLLB_CODES:
        return NLLB_CODES[base]
    raise WorkerError("unsupported_language", f"Idioma não suportado pelo NLLB: {code}")


def translate(params: dict, models_dir: Path, progress: Callable[..., None]) -> dict:
    import ctranslate2
    import sentencepiece as spm

    texts: list[str] = params.get("texts") or []
    model_name = params.get("model", "nllb-200-distilled-600M")
    if model_name not in TRANSLATION_MODELS:
        raise WorkerError("unknown_model", f"Modelo de tradução desconhecido: {model_name}")
    path = translation_dir(models_dir, model_name)
    if not is_installed(path):
        raise WorkerError("model_not_installed", f"O modelo de tradução '{model_name}' não está instalado. Baixe-o em Modelos de IA.")

    src = to_nllb(params["source_language"])
    tgt = to_nllb(params.get("target_language", "pt-BR"))
    if not texts:
        return {"translations": []}

    device, _ = resolve_device(params.get("device"), None)
    threads = int(params.get("threads") or default_threads())
    log(f"nllb src={src} tgt={tgt} n={len(texts)} device={device} threads={threads}")
    progress(0.0, "Carregando modelo de tradução", force=True)
    translator = ctranslate2.Translator(str(path), device=device, compute_type="int8" if device == "cpu" else "auto",
                                        inter_threads=1, intra_threads=threads)
    sp = spm.SentencePieceProcessor(model_file=str(path / "sentencepiece.bpe.model"))

    results: list[str] = []
    batch_size = 16
    for i in range(0, len(texts), batch_size):
        chunk = texts[i:i + batch_size]
        tokens = [[src, *sp.encode(t, out_type=str), "</s>"] for t in chunk]
        out = translator.translate_batch(
            tokens,
            target_prefix=[[tgt]] * len(chunk),
            beam_size=4,
            max_batch_size=batch_size,
            max_decoding_length=256,
            repetition_penalty=1.1,
            no_repeat_ngram_size=4,
        )
        for original, r in zip(chunk, out, strict=True):
            hyp = r.hypotheses[0]
            if hyp and hyp[0] == tgt:
                hyp = hyp[1:]
            translated = sp.decode(hyp).strip()
            results.append(translated or original)
        progress((i + len(chunk)) / len(texts), "Traduzindo")
    return {"translations": results}
