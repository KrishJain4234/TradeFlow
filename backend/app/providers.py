from __future__ import annotations

import base64
import importlib.util
import logging
import math
import os
import platform
import tempfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import httpx
from dotenv import load_dotenv

from app.core.config import settings

logger = logging.getLogger(__name__)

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


def provider_status() -> dict[str, Any]:
    sarvam_ready = bool(os.getenv("SARVAM_API_KEY"))
    return {
        "nivesh": bool(get_nivesh_transcribe_url()),
        "sarvam_stt": sarvam_ready,
        "sarvam": sarvam_ready,
        "sarvam_stt": sarvam_ready,
        "pollinations": bool(get_pollinations_key()),
        "anthropic": bool(get_anthropic_key()),
        "market_data": importlib.util.find_spec("yfinance") is not None,
        "news": True,
        "windows_tts": platform.system() == "Windows",
        "browser_tts": True,
    }


def get_nivesh_transcribe_url() -> str:
    if "NIVESH_TRANSCRIBE_URL" in os.environ:
        return os.environ["NIVESH_TRANSCRIBE_URL"].strip().rstrip("/")
    return (settings.NIVESH_TRANSCRIBE_URL or "").strip().rstrip("/")


def nivesh_transcribe(audio: str, language: str, dictionary: dict[str, str] | None = None) -> dict[str, Any]:
    """Send audio to the Nivesh model deployed on Modal."""
    endpoint = get_nivesh_transcribe_url()
    if not endpoint:
        raise RuntimeError("Nivesh transcription is not configured")

    if len(audio) > 34_000_000:
        raise ValueError("Audio exceeds the 25 MB provider limit")
    if not audio.startswith("UklGR"):
        raise ValueError("Nivesh transcription requires base64 encoded WAV audio")

    headers = {"Content-Type": "application/json"}
    token_id = os.getenv("MODAL_PROXY_TOKEN_ID") or settings.MODAL_PROXY_TOKEN_ID
    token_secret = os.getenv("MODAL_PROXY_TOKEN_SECRET") or settings.MODAL_PROXY_TOKEN_SECRET
    if token_id:
        headers["Modal-Key"] = token_id
    if token_secret:
        headers["Modal-Secret"] = token_secret

    response = httpx.post(
        endpoint,
        headers=headers,
        json={"audio": audio, "language": language, "dictionary": dictionary or {}},
        timeout=float(os.getenv("NIVESH_TRANSCRIBE_TIMEOUT_SECONDS") or settings.NIVESH_TRANSCRIBE_TIMEOUT_SECONDS),
    )
    response.raise_for_status()
    payload = response.json()
    text = (payload.get("text") or "").strip()
    if not text:
        raise RuntimeError("Nivesh returned an empty transcript")
    return {
        "text": text,
        "language": payload.get("language") or language,
        "provider": "Nivesh",
    }


def sarvam_transcribe(audio: str, language: str) -> dict[str, Any]:
    """Fallback speech-to-text using Sarvam AI."""
    key = os.getenv("SARVAM_API_KEY")
    if not key:
        raise RuntimeError("Sarvam STT is not configured")
    if len(audio) > 34_000_000:
        raise ValueError("Audio exceeds the 25 MB provider limit")
    if not audio.startswith("UklGR"):
        raise ValueError("Sarvam transcription requires base64 encoded WAV audio")

    raw_bytes = base64.b64decode(audio)
    lang_code = LANGUAGE_CODES.get(language, "unknown")
    response = httpx.post(
        "https://api.sarvam.ai/speech-to-text",
        headers={"api-subscription-key": key},
        files={"file": ("audio.wav", raw_bytes, "audio/wav")},
        data={"model": os.getenv("SARVAM_STT_MODEL", "saarika:v2.5"), "language_code": lang_code},
        timeout=45,
    )
    response.raise_for_status()
    payload = response.json()
    text = (payload.get("transcript") or "").strip()
    if not text:
        raise RuntimeError("Sarvam returned an empty transcript")
    detected = (payload.get("language_code") or "").split("-")[0] or language
    return {
        "text": text,
        "language": detected,
        "provider": "sarvam",
    }


def transcribe_audio(audio: str, language: str, dictionary: dict[str, str] | None = None) -> dict[str, Any]:
    """Transcribe speech using Nivesh on Modal first, falling back to Sarvam AI STT."""
    try:
        return nivesh_transcribe(audio, language, dictionary)
    except ValueError:
        raise
    except Exception:
        if os.getenv("SARVAM_API_KEY"):
            return sarvam_transcribe(audio, language)
        raise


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
    if not frame.empty and "Close" in frame:
        frame = frame.dropna(subset=["Close"])
    if frame.empty:
        return {"available": False, "symbol": symbol, "message": "No market price data returned by the provider."}
    latest = frame.iloc[-1]
    previous = frame.iloc[-2] if len(frame.index) > 1 else latest
    price = float(latest["Close"])
    previous_close = float(previous["Close"])
    if not (math.isfinite(price) and math.isfinite(previous_close)):
        return {"available": False, "symbol": symbol, "message": "No finite market price data returned by the provider."}
    stamp = frame.index[-1]
    timestamp = stamp.isoformat() if hasattr(stamp, "isoformat") else str(stamp)
    return {
        "available": True, "symbol": symbol.upper(), "provider_symbol": ticker,
        "price": price, "previous_close": previous_close,
        "change": price - previous_close,
        "change_percent": ((price - previous_close) / previous_close * 100) if previous_close else None,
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
        except Exception:
            logger.exception("Market data lookup failed for %s", symbol)
            errors.append({"symbol": symbol, "message": "Market data is currently unavailable."})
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
