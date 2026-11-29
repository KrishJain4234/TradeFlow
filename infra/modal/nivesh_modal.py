"""Modal deployment for Nivesh, backed by bodhan-ai/indic-transcribe-core.

Deploy with:
    modal deploy infra/modal/nivesh_modal.py

Create the Modal secret `huggingface-secret` with:
  HF_TOKEN
"""

from __future__ import annotations

import base64
import io
import os
import sys
import tempfile
import wave
from pathlib import Path
from typing import Any

import modal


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
    marker = MODEL_DIR / ".ready"
    if marker.exists():
        return MODEL_DIR

    from huggingface_hub import snapshot_download

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        repo_id="bodhan-ai/indic-transcribe-core",
        token=os.environ["HF_TOKEN"],
        local_dir=str(MODEL_DIR),
        # Pin this to a commit SHA before production deployment.
        # revision="COMMIT_SHA",
    )
    marker.write_text("ready\n", encoding="utf-8")
    MODEL_VOLUME.commit()
    return MODEL_DIR


def audio_duration_seconds(audio_bytes: bytes) -> float:
    try:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wav:
            return wav.getnframes() / float(wav.getframerate() or 1)
    except (wave.Error, EOFError):
        return 0.0


@app.cls(
    image=image,
    gpu="T4",
    volumes={"/model-cache": MODEL_VOLUME},
    secrets=[modal.Secret.from_name("huggingface-secret")],
    timeout=180,
    scaledown_window=300,
)
class NiveshService:
    @modal.enter()
    def load(self) -> None:
        model_dir = ensure_model()
        sys.path.insert(0, str(model_dir))
        from indic_transcribe import IndicTranscribe

        self.model = IndicTranscribe.from_pretrained(str(model_dir))

    @modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
    def transcribe(self, payload: dict[str, Any]) -> dict[str, Any]:
        audio = payload.get("audio")
        if not isinstance(audio, str) or not audio.startswith("UklGR"):
            raise ValueError("audio must be base64 encoded WAV data")
        audio_bytes = base64.b64decode(audio)
        language = str(payload.get("language") or "auto").split("-")[0].lower()
        language = None if language in {"auto", "unknown", ""} else language

        with tempfile.NamedTemporaryFile(suffix=".wav") as handle:
            handle.write(audio_bytes)
            handle.flush()
            if audio_duration_seconds(audio_bytes) > 45:
                from long_form import transcribe_long

                text = transcribe_long(self.model, handle.name, lang=language)
                detected = language
            else:
                if language:
                    text = self.model(handle.name, lang=language)
                    detected = language
                else:
                    text, lid = self.model.transcribe(handle.name, return_lid=True)
                    detected = lid.get("lang") if isinstance(lid, dict) else None

        return {"text": str(text).strip(), "language": detected, "provider": "Nivesh"}
