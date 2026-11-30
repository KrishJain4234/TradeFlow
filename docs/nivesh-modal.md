# Nivesh on Modal

Nivesh is TradeFlow's Modal-hosted speech-to-text model. The Modal deployment downloads the upstream `bodhan-ai/indic-transcribe-core` checkpoint from Hugging Face into a persistent Modal Volume and serves transcription requests. TradeFlow sends audio to this endpoint through `POST /api/voice/transcribe`. In Auto-detect mode, Sarvam Saaras detects the spoken language first and Nivesh transcribes with that language hint. A manually selected language goes directly to Nivesh. If Sarvam detection fails, Nivesh receives the audio in auto-detect mode; browser speech recognition and typed input remain available if transcription is unavailable.

## Access and model terms

The Hugging Face repository is gated. Accept its access conditions and create a read token, then store that token in a Modal secret. The model license asks users to request permission before hosting the model for others; obtain that approval before exposing the Nivesh endpoint to TradeFlow clients.

## Deploy Nivesh

From the project root, install and authenticate the Modal CLI, then create the secret and deploy:

```powershell
python -m pip install modal
modal setup
modal secret create huggingface-secret HF_TOKEN="hf_..."
modal deploy infra/modal/nivesh_modal.py
```

The first deployment downloads the checkpoint into the `tradeflow-nivesh-cache` Modal Volume. Later container starts reuse that stored copy. The endpoint runs on a T4 GPU and requires Modal proxy authentication.

## Configure TradeFlow

Use the deployed endpoint URL shown by Modal and the proxy credentials for that endpoint in the backend environment:

```dotenv
NIVESH_TRANSCRIBE_URL=https://<workspace>--tradeflow-nivesh-niveshservice-transcribe.modal.run
MODAL_PROXY_TOKEN_ID=...
MODAL_PROXY_TOKEN_SECRET=...
NIVESH_TRANSCRIBE_TIMEOUT_SECONDS=120
```

The endpoint route name can vary with Modal's generated URL. Copy the exact URL shown by the deployment output. In Docker Compose, the backend receives these variables from the project `.env` file.

Nivesh accepts an explicit language code or `auto` for language identification and transcription. Auto-detect requests use Sarvam first; if Sarvam cannot identify a language or is unavailable, Nivesh receives the audio in `auto` mode. Audio longer than 45 seconds uses the model's chunked helper. Configure `SARVAM_API_KEY` and optionally `SARVAM_STT_MODEL` (defaults to `saaras:v4`) to enable Sarvam detection.
