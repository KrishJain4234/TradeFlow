from __future__ import annotations

import base64
import importlib.util
import io
import os
import platform
import tempfile
import wave
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import httpx
from dotenv import load_dotenv

from app.core.config import settings

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
load_dotenv(ROOT.parent / ".env")

POLLINATIONS_API_KEY: str = os.getenv("POLLINATIONS_API_KEY") or settings.POLLINATIONS_API_KEY
POLLINATIONS_BASE_URL: str = (os.getenv("POLLINATIONS_BASE_URL") or settings.POLLINATIONS_BASE_URL or "https://text.pollinations.ai/v1").rstrip("/")
POLLINATIONS_MODEL: str = os.getenv("POLLINATIONS_MODEL") or settings.POLLINATIONS_MODEL or "openai-fast"


def get_anthropic_key() -> str:
    return os.getenv("ANTHROPIC_API_KEY") or settings.ANTHROPIC_API_KEY


def get_anthropic_model() -> str:
    return os.getenv("ANTHROPIC_MODEL") or settings.ANTHROPIC_MODEL or "claude-sonnet-4-5"

INDIAN_RSS_FEEDS: tuple[tuple[str, str], ...] = (
    ("Economic Times Markets", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"),
    ("Economic Times Stocks", "https://economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms"),
    ("Moneycontrol Market Reports", "https://www.moneycontrol.com/rss/marketreports.xml"),
    ("LiveMint Markets", "https://www.livemint.com/rss/markets"),
)

LANGUAGE_CODES = {
    "en": "en-IN", "hi": "hi-IN", "kn": "kn-IN", "mr": "mr-IN", "gu": "gu-IN", "ta": "ta-IN"
}
LANGUAGE_NAMES = {
    "en": "English", "hi": "Hindi", "kn": "Kannada", "mr": "Marathi", "gu": "Gujarati", "ta": "Tamil"
}
SYMBOLS = {
    "RELIANCE": "RELIANCE.NS", "INFY": "INFY.NS", "TCS": "TCS.NS", "HDFCBANK": "HDFCBANK.NS",
}


def get_pollinations_key() -> str:
    if "POLLINATIONS_API_KEY" in os.environ:
        return os.environ["POLLINATIONS_API_KEY"]
    if not os.environ:
        return ""
    return POLLINATIONS_API_KEY


def get_pollinations_base_url() -> str:
    return (os.getenv("POLLINATIONS_BASE_URL") or POLLINATIONS_BASE_URL).rstrip("/")


def get_pollinations_model() -> str:
    return os.getenv("POLLINATIONS_MODEL") or POLLINATIONS_MODEL


def _pollinations_enabled() -> bool:
    return bool(get_pollinations_key()) or os.getenv("ENABLE_POLLINATIONS", "").lower() == "true"


def _pollinations_headers() -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    key = get_pollinations_key()
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return headers


_WHISPER_CACHE: dict[str, Any] = {}


def _resolve_merged_model_dir() -> Path | None:
    candidates = [
        os.getenv("LOCAL_WHISPER_MODEL_DIR", "").strip(),
        "/app/models/merged",
        str(ROOT / "src" / "merged"),
        str(ROOT / "models" / "merged"),
    ]
    for candidate in candidates:
        if not candidate:
            continue
        path = Path(candidate)
        if path.is_dir() and (path / "model.safetensors").exists() and (path / "config.json").exists():
            return path
    return None


def provider_status() -> dict[str, Any]:
    local_whisper_ready = (
        _resolve_merged_model_dir() is not None
        and importlib.util.find_spec("transformers") is not None
        and importlib.util.find_spec("torch") is not None
    )
    sarvam_ready = bool(os.getenv("SARVAM_API_KEY"))
    return {
        "local_whisper": local_whisper_ready,
        "sarvam_stt": sarvam_ready,
        "wispr": bool(os.getenv("WISPR_API_KEY")),
        "sarvam": sarvam_ready,
        "pollinations": bool(get_pollinations_key()),
        "anthropic": bool(get_anthropic_key()),
        "market_data": importlib.util.find_spec("yfinance") is not None,
        "news": True,
        "windows_tts": platform.system() == "Windows",
        "browser_tts": True,
    }


def _validate_wav_base64(audio: str) -> bytes:
    if len(audio) > 34_000_000:
        raise ValueError("Audio exceeds the 25 MB provider limit")
    if not audio.startswith("UklGR"):
        raise ValueError("Voice transcription requires base64 encoded WAV audio")
    return base64.b64decode(audio)


def _decode_wav_mono_16k(wav_bytes: bytes):
    import numpy as np

    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        framerate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())

    if sampwidth == 2:
        pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 4:
        pcm = np.frombuffer(frames, dtype=np.int32).astype(np.float32) / 2147483648.0
    elif sampwidth == 1:
        pcm = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth}")

    if channels > 1:
        pcm = pcm.reshape(-1, channels).mean(axis=1)

    if framerate != 16000 and len(pcm) > 0:
        duration = len(pcm) / float(framerate)
        target_len = max(1, int(round(duration * 16000)))
        old_idx = np.linspace(0, len(pcm) - 1, num=len(pcm))
        new_idx = np.linspace(0, len(pcm) - 1, num=target_len)
        pcm = np.interp(new_idx, old_idx, pcm).astype(np.float32)

    return pcm


def _get_local_whisper():
    model_dir = _resolve_merged_model_dir()
    if model_dir is None:
        raise RuntimeError("Local merged Whisper model directory was not found")
    cached = _WHISPER_CACHE.get("bundle")
    if cached and cached.get("dir") == str(model_dir):
        return cached["processor"], cached["model"], cached["device"]

    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = WhisperProcessor.from_pretrained(str(model_dir))
    model = WhisperForConditionalGeneration.from_pretrained(str(model_dir))
    model.to(device)
    model.eval()
    _WHISPER_CACHE["bundle"] = {"dir": str(model_dir), "processor": processor, "model": model, "device": device}
    return processor, model, device


def local_whisper_transcribe(audio: str, language: str, dictionary: dict[str, str] | None = None) -> dict[str, Any]:
    wav_bytes = _validate_wav_base64(audio)
    samples = _decode_wav_mono_16k(wav_bytes)
    if len(samples) == 0:
        raise ValueError("Empty WAV audio")

    import torch

    processor, model, device = _get_local_whisper()
    language_hint = language.split("-")[0].lower() if language else "auto"
    inputs = processor(samples, sampling_rate=16000, return_tensors="pt")
    input_features = inputs.input_features.to(device)
    generate_kwargs: dict[str, Any] = {"task": "transcribe"}
    if language_hint not in {"auto", "unknown"} and language_hint in LANGUAGE_NAMES:
        generate_kwargs["language"] = LANGUAGE_NAMES[language_hint].lower()
    if dictionary:
        prompt_terms = ", ".join(list(dict.fromkeys([*dictionary.keys(), *dictionary.values()]))[:20])
        if prompt_terms:
            try:
                generate_kwargs["prompt_ids"] = processor.get_prompt_ids(prompt_terms, return_tensors="pt").to(device)
            except Exception:
                pass

    with torch.no_grad():
        predicted_ids = model.generate(input_features, **generate_kwargs)
    text = processor.batch_decode(predicted_ids, skip_special_tokens=True)[0].strip()
    if not text:
        raise RuntimeError("Local Whisper returned an empty transcript")
    detected_language = language_hint if language_hint in LANGUAGE_NAMES else None
    if detected_language is None and predicted_ids.shape[-1] > 1:
        try:
            language_token = processor.tokenizer.convert_ids_to_tokens(int(predicted_ids[0, 1].item()))
            if language_token.startswith("<|") and language_token.endswith("|>"):
                detected_language = language_token[2:-2]
        except Exception:
            pass
    return {"text": text, "language": detected_language or language_hint, "provider": "local-whisper-merged"}


def sarvam_transcribe(audio: str, language: str) -> dict[str, Any]:
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        raise RuntimeError("Sarvam STT is not configured")
    wav_bytes = _validate_wav_base64(audio)
    language_hint = language.split("-")[0].lower() if language else "auto"
    language_code = "unknown" if language_hint in {"auto", "unknown"} else LANGUAGE_CODES.get(language_hint, "unknown")
    data = {
        "model": os.getenv("SARVAM_STT_MODEL", "saaras:v4"),
        "language_code": language_code,
    }
    response = httpx.post(
        "https://api.sarvam.ai/speech-to-text",
        headers={"api-subscription-key": key},
        data=data,
        files={"file": ("audio.wav", wav_bytes, "audio/wav")},
        timeout=45,
    )
    response.raise_for_status()
    payload = response.json()
    text = (payload.get("transcript") or payload.get("text") or "").strip()
    if not text:
        raise RuntimeError("Sarvam STT returned an empty transcript")
    return {
        "text": text,
        "language": payload.get("language_code") or (None if language_code == "unknown" else language_code),
        "provider": "sarvam",
    }


def transcribe_audio(audio: str, language: str, dictionary: dict[str, str] | None = None) -> dict[str, Any]:
    """Transcribe speech, using Sarvam language detection first when language is auto."""
    errors: list[str] = []

    if language.split("-")[0].lower() in {"auto", "unknown", ""}:
        sarvam_result: dict[str, Any] | None = None
        detected_language: str | None = None
        try:
            # Sarvam STT returns both a transcript and detected language. Use it
            # as the language detector, then give that language to local Whisper.
            sarvam_result = sarvam_transcribe(audio, "auto")
            detected_language = sarvam_result.get("language")
            if detected_language:
                detected_language = detected_language.split("-")[0].lower()
            if detected_language not in LANGUAGE_NAMES:
                detected_language = None
        except ValueError:
            raise
        except Exception as exc:
            errors.append(f"sarvam_detection:{type(exc).__name__}")

        try:
            result = local_whisper_transcribe(audio, detected_language or "auto", dictionary)
            if detected_language:
                result["language"] = detected_language
                result["language_detection_provider"] = "sarvam"
            return result
        except ValueError:
            raise
        except Exception as exc:
            errors.append(f"local_whisper:{type(exc).__name__}")
            # Sarvam already transcribed the audio during detection; retain that
            # usable transcript if local Whisper is unavailable.
            if sarvam_result and sarvam_result.get("text"):
                return sarvam_result

        if os.getenv("WISPR_API_KEY"):
            return wispr_transcribe(audio, detected_language or "auto", dictionary or {})
        raise RuntimeError(f"Voice transcription unavailable ({', '.join(errors)})")

    try:
        return local_whisper_transcribe(audio, language, dictionary)
    except ValueError:
        raise
    except Exception as exc:
        errors.append(f"local_whisper:{type(exc).__name__}")

    try:
        return sarvam_transcribe(audio, language)
    except ValueError:
        raise
    except Exception as exc:
        errors.append(f"sarvam:{type(exc).__name__}")

    if os.getenv("WISPR_API_KEY"):
        return wispr_transcribe(audio, language, dictionary or {})

    raise RuntimeError(f"Voice transcription unavailable ({', '.join(errors)})")


def wispr_transcribe(audio: str, language: str, dictionary: dict[str, str]) -> dict[str, Any]:
    key = os.getenv("WISPR_API_KEY")
    if not key:
        raise RuntimeError("Wispr Flow is not configured")
    if len(audio) > 34_000_000:
        raise ValueError("Audio exceeds the 25 MB provider limit")
    if not audio.startswith("UklGR"):
        raise ValueError("Wispr Flow requires base64 encoded WAV audio")
    language_hint = language.split("-")[0].lower() if language else "auto"
    terms = list(dict.fromkeys([*dictionary.keys(), *dictionary.values(), "NIFTY", "SENSEX", *SYMBOLS.keys()]))[:100]
    payload = {
        "audio": audio,
        "language": [language_hint] if language_hint not in {"auto", "unknown"} and len(language_hint) in {2, 3} and language_hint.isalpha() else ["en", "as", "bn", "brx", "doi", "gu", "hi", "kn", "ks", "kok", "mai", "ml", "mni", "mr", "ne", "or", "pa", "sa", "sat", "sd", "ta", "te", "ur"],
        "context": {"app": {"name": "TradeFlow", "type": "ai"}, "dictionary_context": terms},
    }
    response = httpx.post("https://api.wisprflow.ai/api", headers={"Authorization": f"Bearer {key}"}, json=payload, timeout=60)
    response.raise_for_status()
    result = response.json()
    return {"text": result.get("text", ""), "language": result.get("detected_language"), "provider": "wispr"}


def translate_text(text: str, target: str, source: str = "auto") -> dict[str, str] | None:
    """Translate text using Sarvam AI (mayura:v1). Returns None if Sarvam is unavailable."""
    key = os.getenv("SARVAM_API_KEY")
    target_code = LANGUAGE_CODES.get(target)
    if not key or not target_code or len(text) > 1800:
        return None
    source_code = "auto" if source == "auto" else LANGUAGE_CODES.get(source, source)
    payload: dict[str, Any] = {
        "input": text,
        "source_language_code": source_code,
        "target_language_code": target_code,
        "model": "mayura:v1",
        "mode": "modern-colloquial",
        "numerals_format": "international",
    }
    response = httpx.post(
        "https://api.sarvam.ai/translate",
        headers={"api-subscription-key": key},
        json=payload,
        timeout=20,
    )
    response.raise_for_status()
    data = response.json()
    translated = (data.get("translated_text") or "").strip()
    if not translated:
        return None
    return {"text": translated, "source_language": data.get("source_language_code", source)}


def sarvam_speech(text: str, language: str) -> tuple[bytes, str] | None:
    key = os.getenv("SARVAM_API_KEY")
    language_code = LANGUAGE_CODES.get(language)
    if not key or not language_code or not text.strip():
        return None
    payload = {
        "text": text[:2500],
        "language_code": language_code,
        "model": os.getenv("SARVAM_TTS_MODEL", "bulbul:v4-flash"),
        "speaker": os.getenv("SARVAM_TTS_SPEAKER", "shubh_enhi_ads"),
        "output_audio_codec": "mp3",
        "enable_preprocessing": True,
    }
    response = httpx.post(
        "https://api.sarvam.ai/text-to-speech",
        headers={"api-subscription-key": key}, json=payload, timeout=45,
    )
    response.raise_for_status()
    audio = response.json()["audios"][0]
    return base64.b64decode(audio), "audio/mpeg"


def windows_speech(text: str, language: str) -> tuple[bytes, str] | None:
    if platform.system() != "Windows" or not text.strip():
        return None
    try:
        import pyttsx3

        engine = pyttsx3.init("sapi5")
        prefix = LANGUAGE_CODES.get(language, "en-IN").split("-")[0].casefold()
        for voice in engine.getProperty("voices"):
            details = " ".join([str(voice.id), str(voice.name), *(str(item) for item in getattr(voice, "languages", []))]).casefold()
            if prefix in details:
                engine.setProperty("voice", voice.id)
                break
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp:
            filename = temp.name
        try:
            engine.save_to_file(text[:2500], filename)
            engine.runAndWait()
            audio = Path(filename).read_bytes()
            return audio, "audio/wav"
        finally:
            engine.stop()
            Path(filename).unlink(missing_ok=True)
    except Exception:
        return None


def synthesize(text: str, language: str) -> tuple[bytes, str, str] | None:
    try:
        audio = sarvam_speech(text, language)
        if audio:
            return audio[0], audio[1], "sarvam"
    except Exception:
        pass
    audio = windows_speech(text, language)
    if audio:
        return audio[0], audio[1], "windows"
    return None


def resolve_provider_symbol(symbol: str) -> str:
    canonical = symbol.upper().strip()
    return SYMBOLS.get(canonical, f"{canonical}.NS")


def _yahoo_ticker(symbol: str):
    import yfinance as yf
    from curl_cffi import requests

    # Bound lookup latency when the provider or network is unavailable.
    session = requests.Session(impersonate="chrome", timeout=8)
    return yf.Ticker(resolve_provider_symbol(symbol), session=session)


def market_snapshot(symbol: str) -> dict[str, Any]:
    ticker = resolve_provider_symbol(symbol)
    frame = _yahoo_ticker(symbol).history(period="5d", interval="1d", auto_adjust=False)
    if frame.empty:
        return {"available": False, "symbol": symbol, "message": "No market price data returned by the provider."}
    latest = frame.iloc[-1]
    previous = frame.iloc[-2] if len(frame.index) > 1 else latest
    stamp = frame.index[-1]
    timestamp = stamp.isoformat() if hasattr(stamp, "isoformat") else str(stamp)
    return {
        "available": True, "symbol": symbol.upper(), "provider_symbol": ticker,
        "price": float(latest["Close"]), "previous_close": float(previous["Close"]),
        "change": float(latest["Close"] - previous["Close"]),
        "change_percent": float((latest["Close"] - previous["Close"]) / previous["Close"] * 100) if previous["Close"] else None,
        "data_timestamp": timestamp, "data_label": "Yahoo Finance prototype data; verify before use",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


DEFAULT_MARKET_SYMBOLS = ("RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK", "SBIN", "ITC", "MARUTI", "SUNPHARMA", "BHARTIARTL")


def market_quotes(symbols: list[str] | None = None) -> dict[str, Any]:
    """Provider boundary for Stocks and Screener pages.

    yFinance is the current free provider. Upstox can replace this function once
    an access token is configured, without changing the API contract or frontend.
    """
    requested = symbols or list(DEFAULT_MARKET_SYMBOLS)
    quotes: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    for symbol in requested[:40]:
        try:
            quote = market_snapshot(symbol)
            if quote.get("available"):
                quotes.append(quote)
            else:
                errors.append({"symbol": symbol, "message": quote.get("message", "Unavailable")})
        except Exception as exc:
            errors.append({"symbol": symbol, "message": str(exc)})
    return {
        "provider": "yfinance",
        "upstox_ready": True,
        "quotes": quotes,
        "errors": errors,
        "data_label": "Yahoo Finance prototype data; verify before use",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


def company_information(symbol: str) -> dict[str, Any]:
    ticker = resolve_provider_symbol(symbol)
    info = _yahoo_ticker(symbol).get_info()
    if not info:
        return {"available": False, "symbol": symbol.upper(), "message": "Company data is unavailable from the provider."}
    wanted = ("longName", "sector", "industry", "website", "marketCap", "trailingPE", "forwardPE", "dividendYield", "longBusinessSummary")
    return {
        "available": True, "symbol": symbol.upper(), "provider_symbol": ticker,
        "company": {key: info[key] for key in wanted if info.get(key) is not None},
        "data_label": "Yahoo Finance company profile; verify source freshness",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


def _parse_rss_xml(xml_text: str, default_publisher: str, limit: int = 8) -> list[dict[str, Any]]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    items: list[dict[str, Any]] = []
    for node in root.findall(".//item")[: max(1, min(limit, 20))]:
        raw_title = (node.findtext("title") or "").strip()
        link = (node.findtext("link") or "").strip()
        pub_date = (node.findtext("pubDate") or "").strip() or None
        source_el = node.find("source")
        publisher = (source_el.text or "").strip() if source_el is not None and source_el.text else default_publisher
        title = raw_title
        if source_el is not None and publisher and title.endswith(f" - {publisher}"):
            title = title[: -len(f" - {publisher}")].strip()
        if title and link:
            items.append({
                "title": title,
                "publisher": publisher or default_publisher,
                "url": link,
                "published_at": pub_date,
            })
    return items


def _fetch_rss_url(url: str, default_publisher: str, limit: int = 8) -> list[dict[str, Any]]:
    try:
        resp = httpx.get(
            url,
            headers={"User-Agent": "TradeFlow/1.0 (+https://tradeflow.local)"},
            follow_redirects=True,
            timeout=5.0,
        )
        resp.raise_for_status()
        return _parse_rss_xml(resp.text, default_publisher, limit=limit)
    except Exception:
        return []


def indian_market_news(query: str = "", limit: int = 8) -> dict[str, Any]:
    capped = max(1, min(limit, 12))
    cleaned_query = " ".join(query.strip().split())
    collected: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    def _add_articles(articles: list[dict[str, Any]]) -> None:
        for article in articles:
            key = (article.get("url") or article.get("title") or "").casefold()
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            collected.append(article)

    if cleaned_query:
        lowered = cleaned_query.casefold()
        search_terms = cleaned_query if any(tok in lowered for tok in ("india", "nse", "bse", "nifty", "sensex", "rbi", "sebi", "stock", "share")) else f"{cleaned_query} India stock market"
        gnews_url = f"https://news.google.com/rss/search?q={quote_plus(search_terms)}&hl=en-IN&gl=IN&ceid=IN:en"
        _add_articles(_fetch_rss_url(gnews_url, "Google News India", limit=capped))

    # Also pull from major Indian financial RSS feeds (filtered by query keywords if provided).
    query_tokens = [tok for tok in cleaned_query.casefold().split() if len(tok) >= 3]
    if len(collected) < capped:
        feed_items: list[dict[str, Any]] = []
        for publisher, feed_url in INDIAN_RSS_FEEDS:
            if len(collected) + len(feed_items) >= capped * 2:
                break
            feed_items.extend(_fetch_rss_url(feed_url, publisher, limit=capped))
        if query_tokens:
            matched = [item for item in feed_items if any(tok in (item.get("title") or "").casefold() for tok in query_tokens)]
            _add_articles(matched)
            if not collected:
                _add_articles(feed_items)
        else:
            _add_articles(feed_items)

    results = collected[:capped]
    return {
        "available": bool(results),
        "query": cleaned_query or "Indian stock market",
        "articles": results,
        "data_label": "Indian financial RSS feeds (Google News India, Economic Times, Moneycontrol, LiveMint)",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }


def market_news(symbol: str, limit: int = 5) -> dict[str, Any]:
    capped = max(1, min(limit, 10))
    results: list[dict[str, Any]] = []
    source_labels: list[str] = []
    try:
        articles = _yahoo_ticker(symbol).news or []
        for item in articles[:capped]:
            content = item.get("content", item)
            canonical = content.get("canonicalUrl") or {}
            provider = content.get("provider") or {}
            title = content.get("title") or item.get("title")
            url = canonical.get("url") or item.get("link")
            if title or url:
                results.append({
                    "title": title,
                    "publisher": provider.get("displayName") or item.get("publisher") or "Yahoo Finance",
                    "url": url,
                    "published_at": content.get("pubDate") or item.get("providerPublishTime"),
                })
        if results:
            source_labels.append("Yahoo Finance")
    except Exception:
        pass

    if len(results) < capped:
        rss_data = indian_market_news(f"{symbol.upper()} NSE share", limit=capped)
        existing_urls = {r.get("url") for r in results if r.get("url")}
        added_rss = False
        for article in rss_data.get("articles", []):
            if article.get("url") in existing_urls:
                continue
            results.append(article)
            added_rss = True
            if len(results) >= capped:
                break
        if added_rss:
            source_labels.append("Indian financial RSS")

    return {
        "available": bool(results), "symbol": symbol.upper(), "articles": results,
        "data_label": " + ".join(source_labels) if source_labels else "Market news feed",
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }
