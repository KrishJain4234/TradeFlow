"""Modal deployment for Nivesh, backed by bodhan-ai/indic-transcribe-core.

Deploy with:
    modal deploy infra/modal/nivesh_modal.py

Create the Modal secret `huggingface-secret` with:
  HF_TOKEN

To update the pinned model revision:
  1. Find the new commit SHA at:
       https://huggingface.co/bodhan-ai/indic-transcribe-core/commits/main
  2. Update MODEL_REVISION below.
  3. Run:  modal volume delete tradeflow-nivesh-cache
  4. Redeploy: modal deploy infra/modal/nivesh_modal.py
"""

from __future__ import annotations

import base64
import io
import logging
import os
import sys
import tempfile
import wave
from pathlib import Path
from typing import Any

import modal

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Pinned model revision — bump this + delete the volume when updating.
# ---------------------------------------------------------------------------
MODEL_REVISION = "e083ab7dfeeddcb5c0b4a2d7df53f53e7b0f1537"

MODEL_DIR = Path("/model-cache/nivesh")
MODEL_VOLUME = modal.Volume.from_name("tradeflow-nivesh-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi[standard]>=0.115.0",
        "huggingface_hub>=0.26.0",
        "numpy>=1.26.0",
        "soundfile>=0.12.1",
        "torch>=2.2.0",
        "torchaudio>=2.2.0",
        "transformers>=4.44.0",
        "sentencepiece>=0.2.0",
    )
)

app = modal.App("tradeflow-nivesh")


def ensure_model() -> Path:
    """Download the model if the pinned revision isn't already cached.

    The marker file stores the revision SHA so a revision bump automatically
    triggers a fresh download even if the volume already exists.
    """
    marker = MODEL_DIR / ".ready"
    if marker.exists() and marker.read_text(encoding="utf-8").strip() == MODEL_REVISION:
        logger.info("Model cache hit for revision %s", MODEL_REVISION)
        return MODEL_DIR

    logger.info("Downloading model revision %s …", MODEL_REVISION)
    from huggingface_hub import snapshot_download

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        repo_id="bodhan-ai/indic-transcribe-core",
        token=os.environ["HF_TOKEN"],
        local_dir=str(MODEL_DIR),
        revision=MODEL_REVISION,
    )
    marker.write_text(MODEL_REVISION + "\n", encoding="utf-8")
    MODEL_VOLUME.commit()
    logger.info("Model downloaded and volume committed.")
    return MODEL_DIR


def audio_duration_seconds(audio_bytes: bytes) -> float:
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wav:
            return wav.getnframes() / float(wav.getframerate() or 1)
    except (wave.Error, EOFError):
        return 0.0


def _transcribe_file(model: Any, path: str, language: str | None) -> tuple[str, str | None]:
    """Call the IndicTranscribe model and return (text, detected_language)."""
    if language:
        text = model(path, lang=language, use_cache=False)
        return _flatten(text), language
    text, lid = model.transcribe(path, return_lid=True, use_cache=False)
    detected = lid.get("lang") if isinstance(lid, dict) else None
    return _flatten(text), detected


def _flatten(raw: Any) -> str:
    """Convert whatever IndicTranscribe returns into a plain string."""
    if isinstance(raw, str):
        return raw.strip()
    # List of segment objects or dicts with a 'text' field
    if isinstance(raw, (list, tuple)):
        parts = []
        for item in raw:
            if isinstance(item, str):
                parts.append(item)
            elif hasattr(item, "text"):
                parts.append(str(item.text))
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
            else:
                parts.append(str(item))
        return " ".join(parts).strip()
    # Object with a .text attribute (e.g. Hypothesis)
    if hasattr(raw, "text"):
        return str(raw.text).strip()
    return str(raw).strip()


@app.cls(
    image=image,
    gpu="T4",
    volumes={"/model-cache": MODEL_VOLUME},
    secrets=[modal.Secret.from_name("huggingface-secret")],
    timeout=180,
    scaledown_window=10,
)
class NiveshService:
    @modal.enter()
    def load(self) -> None:
        import numpy as np
        import soundfile as sf
        import torch

        model_dir = ensure_model()
        sys.path.insert(0, str(model_dir))
        from indic_transcribe import IndicTranscribe

        device = "cuda" if torch.cuda.is_available() else "cpu"
        # Use float16 on T4 (T4 lacks bfloat16 tensor cores).
        dtype = torch.float16 if device.startswith("cuda") else torch.float32

        logger.info("Loading IndicTranscribe from %s on device=%s dtype=%s …", model_dir, device, dtype)
        self.model = IndicTranscribe.from_pretrained(str(model_dir), device=device, dtype=dtype)
        # transformers>=5.24 breaks IndicCanary's EncoderDecoderCache / past_key_values,
        # causing generation to terminate right after the first subword token (e.g. "H").
        # Disabling KV cache makes both short and long-form decoding work accurately.
        self.model.model.config.use_cache = False
        self.model.model.generation_config.use_cache = False
        logger.info("Model loaded. Running warmup inference …")

        # Warmup: one silent pass to prime CUDA kernels and attention caches.
        # Without this the first real request often gets junk output on cold start.
        silence = np.zeros(16000, dtype=np.float32)  # 1 s of silence @ 16 kHz
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as fh:
            warmup_path = fh.name
        try:
            sf.write(warmup_path, silence, 16000)
            _transcribe_file(self.model, warmup_path, "en")
        except Exception as exc:
            logger.warning("Warmup inference failed (non-fatal): %s", exc)
        finally:
            Path(warmup_path).unlink(missing_ok=True)

        logger.info("Warmup complete. NiveshService is ready.")

    @modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
    def transcribe(self, payload: dict[str, Any]) -> dict[str, Any]:
        audio_b64 = payload.get("audio")
        if not isinstance(audio_b64, str) or not audio_b64.startswith("UklGR"):
            raise ValueError("audio must be base64-encoded WAV data (must start with UklGR)")

        audio_bytes = base64.b64decode(audio_b64)
        duration = audio_duration_seconds(audio_bytes)
        logger.info("Received audio: %.2f s", duration)

        language = str(payload.get("language") or "auto").split("-")[0].lower()
        language = None if language in {"auto", "unknown", ""} else language
        logger.info("Requested language: %s", language or "auto-detect")

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as handle:
            wav_path = handle.name
            handle.write(audio_bytes)

        try:
            if duration > 45:
                from long_form import transcribe_long
                text = transcribe_long(self.model, wav_path, lang=language)
                detected = language
            else:
                text, detected = _transcribe_file(self.model, wav_path, language)
        finally:
            Path(wav_path).unlink(missing_ok=True)

        logger.info("Transcript (%d chars): %r  detected_lang=%s", len(text), text[:80], detected)
        return {"text": text, "language": detected, "provider": "Nivesh"}
