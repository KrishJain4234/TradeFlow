from __future__ import annotations

import re
import unicodedata
import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from . import providers
from .agent import is_in_scope_query, resolve_mutual_fund_route, run_agent
from .auth.deps import get_optional_current_user
from .core.db import get_db
from .core.models import Holding, Portfolio, User
from .limits import enforce_rate_limit

router = APIRouter()

LANGUAGES = {
    "en": "English", "hi": "Hindi", "kn": "Kannada", "mr": "Marathi", "gu": "Gujarati", "ta": "Tamil",
    "bn": "Bengali", "te": "Telugu", "ml": "Malayalam", "pa": "Punjabi", "ur": "Urdu", "or": "Odia",
    "as": "Assamese", "ne": "Nepali", "sa": "Sanskrit", "sd": "Sindhi", "si": "Sinhala",
    "es": "Spanish", "fr": "French", "de": "German", "pt": "Portuguese", "it": "Italian", "nl": "Dutch",
    "ru": "Russian", "zh": "Chinese", "ja": "Japanese", "ko": "Korean", "ar": "Arabic", "tr": "Turkish",
    "vi": "Vietnamese", "th": "Thai", "id": "Indonesian", "ms": "Malay", "tl": "Tagalog", "pl": "Polish",
    "uk": "Ukrainian", "cs": "Czech", "sk": "Slovak", "ro": "Romanian", "hu": "Hungarian", "el": "Greek",
    "sv": "Swedish", "da": "Danish", "no": "Norwegian", "nn": "Norwegian Nynorsk", "fi": "Finnish",
    "is": "Icelandic", "he": "Hebrew", "fa": "Persian", "ps": "Pashto", "sw": "Swahili", "am": "Amharic",
    "af": "Afrikaans", "sq": "Albanian", "hy": "Armenian", "az": "Azerbaijani", "eu": "Basque",
    "be": "Belarusian", "bs": "Bosnian", "bg": "Bulgarian", "ca": "Catalan", "hr": "Croatian",
    "et": "Estonian", "gl": "Galician", "ka": "Georgian", "ht": "Haitian Creole", "ha": "Hausa",
    "haw": "Hawaiian", "ig": "Igbo", "ga": "Irish", "jv": "Javanese", "kk": "Kazakh", "km": "Khmer",
    "ky": "Kyrgyz", "lo": "Lao", "la": "Latin", "lv": "Latvian", "lt": "Lithuanian",
    "lb": "Luxembourgish", "mk": "Macedonian", "mg": "Malagasy", "mt": "Maltese", "mi": "Maori",
    "mn": "Mongolian", "my": "Myanmar (Burmese)", "oc": "Occitan", "sr": "Serbian", "sn": "Shona",
    "sl": "Slovenian", "so": "Somali", "su": "Sundanese", "tg": "Tajik", "tt": "Tatar", "bo": "Tibetan",
    "tk": "Turkmen", "uz": "Uzbek", "cy": "Welsh", "xh": "Xhosa", "yi": "Yiddish", "yo": "Yoruba",
    "zu": "Zulu", "ba": "Bashkir", "br": "Breton", "fo": "Faroese", "ln": "Lingala",
}
ALIASES = {
    "reliance": "RELIANCE", "ril": "RELIANCE", "रिलायंस": "RELIANCE",
    "infosys": "INFY", "infy": "INFY", "इन्फोसिस": "INFY",
    "tcs": "TCS", "tata consultancy": "TCS", "tata consultancy services": "TCS",
    "hdfc bank": "HDFCBANK", "hdfcbank": "HDFCBANK",
    "icici bank": "ICICIBANK", "icicibank": "ICICIBANK",
    "sbi": "SBIN", "state bank of india": "SBIN", "sbin": "SBIN",
    "wipro": "WIPRO",
    "sun pharma": "SUNPHARMA", "sunpharma": "SUNPHARMA",
    "dr reddy": "DRREDDY", "dr. reddy's": "DRREDDY", "drreddy": "DRREDDY",
    "hindustan unilever": "HINDUNILVR", "hindunilvr": "HINDUNILVR", "hul": "HINDUNILVR",
    "tata motors": "TATAMOTORS", "tatamotors": "TATAMOTORS",
    "maruti": "MARUTI", "maruti suzuki": "MARUTI",
}
ACTION_WORDS = {
    "buy": "BUY", "purchase": "BUY", "kharid": "BUY", "kharido": "BUY", "kharidna": "BUY", "खरीदो": "BUY", "खरीदना": "BUY",
    "sell": "SELL", "bech": "SELL", "becho": "SELL", "bechna": "SELL", "बेच": "SELL", "बेचो": "SELL", "बेचना": "SELL",
}
NUMBER_WORDS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "das": 10, "ek": 1, "do": 2, "teen": 3, "char": 4, "paanch": 5,
    "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "दस": 10, "डेढ़": 1.5,
    "दोन": 2, "तीन": 3, "दहा": 10, "पाच": 5,
    "ಒಂದು": 1, "ಎರಡು": 2, "ಮೂರು": 3, "ಹತ್ತು": 10, "ಐದು": 5,
    "એક": 1, "બે": 2, "ત્રણ": 3, "દસ": 10, "પાંચ": 5,
    "ஒன்று": 1, "இரண்டு": 2, "மூன்று": 3, "பத்து": 10, "ஐந்து": 5,
}
ACTION_WORDS.update({"खरेदी": "BUY", "विक्री": "SELL", "खरेदी करा": "BUY", "विका": "SELL", "ખરીદો": "BUY", "વેચો": "SELL", "ಖರೀದಿಸಿ": "BUY", "ಖರೀದಿ": "BUY", "ಮಾರಾಟ": "SELL", "வாங்கு": "BUY", "விற்பனை": "SELL", "விற்க": "SELL"})
GLOSSARY = {
    "pe ratio": {"term": "P/E ratio", "definition": "The price-to-earnings ratio compares a share's price with the company's earnings per share. It describes how much investors pay for each rupee of annual earnings.", "example": "If a share costs ₹200 and earns ₹10 per share, its P/E ratio is 20."},
    "eps": {"term": "EPS", "definition": "Earnings per share (EPS) is a company's profit divided by its number of shares.", "example": "₹100 crore profit across 10 crore shares gives EPS of ₹10."},
    "market capitalisation": {"term": "Market capitalisation", "definition": "The market value of a company’s listed shares, calculated as share price multiplied by shares outstanding.", "example": "10 crore shares priced at ₹100 each imply a market capitalisation of ₹1,000 crore."},
    "dividend yield": {"term": "Dividend yield", "definition": "Annual dividend per share divided by the current share price, expressed as a percentage.", "example": "A ₹5 annual dividend on a ₹100 share is a 5% yield."},
    "bull market": {"term": "Bull market", "definition": "A period when market prices broadly rise and investor confidence is generally positive.", "example": "A sustained broad-market rise may be described as a bull market."},
    "bear market": {"term": "Bear market", "definition": "A period of broad, sustained market declines and generally weak sentiment.", "example": "A prolonged fall across many stocks may be described as a bear market."},
    "mutual fund": {"term": "Mutual fund", "definition": "An investment pool that combines money from investors and invests it according to a stated strategy.", "example": "An index mutual fund may hold a basket designed to track an index."},
    "bonds": {"term": "Bond", "definition": "A bond is a loan to a government or company that may pay interest and return principal under its terms.", "example": "A bond with a 7% coupon pays ₹7 yearly per ₹100 face value, subject to its terms."},
    "portfolio diversification": {"term": "Portfolio diversification", "definition": "Spreading investments across assets to reduce reliance on any one holding or risk.", "example": "Holding different sectors can reduce exposure to a single industry."},
    "stop loss": {"term": "Stop-loss", "definition": "An instruction intended to trigger an exit when a specified price condition is reached; actual execution can differ from the trigger price.", "example": "A stop trigger at ₹90 may initiate an order if the price reaches that level."},
}

_LEARNED_PATTERNS_PATH = Path(__file__).with_name("assistant_intent_patterns.json")


def _learned_research_match(query: str) -> bool:
    """Match previously answered research phrasing without evaluating stored regexes."""
    try:
        patterns = json.loads(_LEARNED_PATTERNS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    if not isinstance(patterns, list):
        return False
    normalized = " ".join(query.casefold().split())
    for item in patterns[-200:]:
        if (
            isinstance(item, dict)
            and item.get("intent") == "market_research"
            and item.get("query") == normalized
        ):
            return True
    return False


def _remember_research_query(query: str) -> None:
    """Persist a normalized exact phrase after tool-backed research."""
    normalized = " ".join(query.casefold().split())
    if not normalized or len(normalized) > 200 or re.search(r"\d", normalized):
        return
    try:
        patterns = json.loads(_LEARNED_PATTERNS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        patterns = []
    if not isinstance(patterns, list):
        patterns = []
    patterns = [
        item for item in patterns
        if isinstance(item, dict)
        and item.get("intent") == "market_research"
        and isinstance(item.get("query"), str)
    ]
    if any(item["query"] == normalized for item in patterns):
        return
    patterns.append({"intent": "market_research", "query": normalized})
    try:
        _LEARNED_PATTERNS_PATH.write_text(json.dumps(patterns[-200:], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError:
        pass


def _validate_voice_dictionary(value: dict[str, str]) -> dict[str, str]:
    if len(value) > 100:
        raise ValueError("dictionary may contain at most 100 entries")
    if any(not key.strip() or len(key) > 100 or not symbol.strip() or len(symbol) > 20 for key, symbol in value.items()):
        raise ValueError("dictionary keys and symbols must be non-empty and within length limits")
    return value

PREDEFINED = {
    "company overview": "Demo knowledge: Infosys is an Indian IT services and consulting company. This short profile is static demo content, not current investment research.",
    "key financial ratios": "Demo knowledge: P/E compares price with earnings; EPS is profit per share; debt-to-equity compares borrowings with shareholder equity. Compare companies within relevant sectors and periods.",
    "recent announcements": "Demo mode has no connected exchange announcement feed. Connect an approved source to retrieve current announcements.",
    "sector summary": "Demo knowledge: An IT sector review commonly considers global technology spending, currency movement, wage costs, deal wins and client demand. These are research prompts, not claims about today's market.",
    "weekly price movement": "Demo mode has no live or historical price feed connected. No current weekly movement is available.",
}

class AssistantRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    language: str = "en"
    dictionary: dict[str, str] = Field(default_factory=dict, max_length=100)
    input_method: Literal["typed", "speech"] = "typed"

    @field_validator("dictionary")
    @classmethod
    def validate_dictionary(cls, value: dict[str, str]) -> dict[str, str]:
        return _validate_voice_dictionary(value)

class ExplainRequest(BaseModel):
    term: str = Field(min_length=1, max_length=100)
    language: str = "en"
    context: str | None = Field(default=None, max_length=500)

class TranscriptionRequest(BaseModel):
    audio: str = Field(min_length=16, max_length=34_000_000)
    language: str = "auto"
    dictionary: dict[str, str] = Field(default_factory=dict, max_length=100)

    @field_validator("dictionary")
    @classmethod
    def validate_dictionary(cls, value: dict[str, str]) -> dict[str, str]:
        return _validate_voice_dictionary(value)

class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str = "en"

class AssistantMessageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    language: str = "en"

def normalize_numbers(text: str) -> str:
    out = "".join(str(unicodedata.digit(char)) if char.isdigit() else char for char in text)
    # Python's \w treats many combining marks in Indic scripts as boundaries.
    # Tokenize Unicode letters/numbers explicitly so e.g. Hindi "खरीदो" stays intact.
    tokens = []
    current = ""
    for char in out:
        if unicodedata.category(char)[0] in "LMN" or char == "_":
            current += char
        else:
            if current:
                tokens.append(current)
                current = ""
            tokens.append(char)
    if current:
        tokens.append(current)
    for index, token in enumerate(tokens):
        if token.casefold() == "do" and index + 2 < len(tokens) and tokens[index + 1].isspace() and tokens[index + 2].casefold() == "not":
            continue
        value = NUMBER_WORDS.get(token.casefold())
        if value is not None:
            tokens[index] = str(value)
    out = "".join(tokens)
    end = r"(?=$|[^\w\u0900-\u0dff])"
    out = re.sub(rf"(?i)(\d+(?:\.\d+)?)\s*(crore|crores|करोड़|करोड|ಕೋಟಿ|கோடி|કરોડ){end}", lambda m: str(float(m.group(1)) * 10_000_000).rstrip("0").rstrip("."), out)
    out = re.sub(rf"(?i)(\d+(?:\.\d+)?)\s*(lakh|lakhs|लाख|ಲಕ್ಷ|લાખ){end}", lambda m: str(float(m.group(1)) * 100_000).rstrip("0").rstrip("."), out)
    out = re.sub(rf"(?i)(\d+(?:\.\d+)?)\s*(thousand|k|हजार|हज़ार|ಸಾವಿರ|ஆயிரம்|હજાર){end}", lambda m: str(float(m.group(1)) * 1000).rstrip("0").rstrip("."), out)
    return out

def resolve_symbol(text: str, dictionary: dict[str, str]) -> str | None:
    candidates = {**ALIASES, **{k.casefold(): v.upper() for k, v in dictionary.items()}}
    folded_text = text.casefold()

    def matches_alias(alias: str) -> bool:
        if not alias:
            return False
        start = 0
        while True:
            index = folded_text.find(alias, start)
            if index < 0:
                return False
            end = index + len(alias)
            before_is_word = index > 0 and (folded_text[index - 1].isalnum() or folded_text[index - 1] == "_")
            after_is_word = end < len(folded_text) and (folded_text[end].isalnum() or folded_text[end] == "_")
            if not before_is_word and not after_is_word:
                return True
            start = index + 1

    matches = [(len(alias), symbol) for alias, symbol in candidates.items() if matches_alias(alias)]
    if not matches:
        return None
    longest = max(length for length, _ in matches)
    symbols = {symbol for length, symbol in matches if length == longest}
    return next(iter(symbols)) if len(symbols) == 1 else None

def response(intent: str, message: str, language: str, **values) -> dict:
    result = {
        "intent": intent, "message": message, "language": language if language in LANGUAGES else "en",
        "requires_clarification": False, "clarification_question": None, "action_type": None,
        "action_payload": None, "requires_approval": False, "sources": [], "ui_action": "STAY",
        "route_target": None, "suggested_actions": [], "extracted_entities": {},
        "original_language": language if language in LANGUAGES else "en", "normalized_text_language": "en",
        "response_language": language if language in LANGUAGES else "en", "language_fallback": False,
        "mode": "demo", "data_label": "Demo knowledge; not live market data",
    }
    result.update(values)
    if language != "en" and result.get("response_language") == language:
        try:
            translated = providers.translate_text(message, target=language, source="en")
        except Exception:
            translated = None
        if translated:
            result["message"] = translated["text"]
            result["response_language"] = language
        else:
            result["response_language"] = "en"
            result["language_fallback"] = True
            result["message"] = f"English fallback (translation service unavailable): {message}"
    currency_values = result.pop("currency_values_inr", [])
    if currency_values:
        result["extracted_entities"] = {**result.get("extracted_entities", {}), "currency_values_inr": currency_values}
    return result


def api_not_set_response(language: str, **base) -> dict:
    """Return a clear message explaining what the AI assistant API does when no key is set."""
    msg = (
        "API key not configured: No AI provider key (POLLINATIONS_API_KEY or ANTHROPIC_API_KEY) is set.\n"
        "This endpoint powers TradeFlow's conversational assistant—understanding English and Indian-language queries, "
        "researching NSE stocks, and preparing review-only order previews.\n"
        "Add POLLINATIONS_API_KEY or ANTHROPIC_API_KEY to .env (and SARVAM_API_KEY for regional translation) to enable live AI responses."
    )
    return response(
        "API_NOT_SET",
        msg,
        language,
        **base,
        mode="unavailable",
        data_label="API key not configured",
        response_language="en",
        suggested_actions=[],
    )


def out_of_scope_response(language: str, **base) -> dict:
    return response(
        "OUT_OF_SCOPE",
        "I can only help with TradeFlow or stock-market questions.",
        language,
        **base,
        mode="guardrail",
        data_label="Scope guardrail",
        response_language="en",
        suggested_actions=[],
    )

@router.post("/api/voice/transcribe")
def transcribe_voice(request: TranscriptionRequest, http_request: Request):
    enforce_rate_limit(http_request, "stt", 15)
    try:
        return providers.transcribe_audio(request.audio, request.language, request.dictionary)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail=(
                "API key not configured: Neither NIVESH_TRANSCRIBE_URL (Modal Whisper) nor SARVAM_API_KEY (backup STT) is configured. "
                "This endpoint converts recorded voice audio in English and Indian languages into text transcripts for the TradeFlow assistant."
            ),
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Voice transcription failed; use browser speech or typed input.") from exc

@router.post("/api/voice/speak")
def speak(request: SpeechRequest, http_request: Request):
    enforce_rate_limit(http_request, "tts", 20)
    result = providers.synthesize(request.text, request.language)
    if not result:
        raise HTTPException(
            status_code=503,
            detail=(
                "API key not configured: SARVAM_API_KEY is not configured for server-side Text-to-Speech. "
                "This endpoint converts TradeFlow's replies into natural Indian-language speech (falling back to browser SpeechSynthesis when unavailable)."
            ),
        )
    audio, content_type, provider = result
    return Response(content=audio, media_type=content_type, headers={"X-TradeFlow-TTS-Provider": provider})

@router.get("/api/research/predefined")
def predefined_queries():
    return {"items": list(PREDEFINED.keys())}

@router.post("/api/education/explain")
def explain(request: ExplainRequest):
    if not ((providers.get_anthropic_key() or "").strip() or (providers.get_pollinations_key() or "").strip()):
        msg = (
            "API key not configured: No AI provider key (POLLINATIONS_API_KEY or ANTHROPIC_API_KEY) is set. "
            "This endpoint explains financial terms (such as P/E ratio, market cap, and SIP) in simple language "
            "and translates explanations into your selected Indian language when configured."
        )
        return {"term": request.term, "message": msg, "definition": msg, "example": "", "language": "en", "response_language": "en", "mode": "unavailable", "source": "unavailable"}
    key = re.sub(r"[^a-z0-9 ]", "", request.term.casefold()).strip()
    for glossary_key, item in GLOSSARY.items():
        if key == glossary_key or key in (item["term"].casefold(), item["term"].casefold().replace("-", " ")):
            target_language = request.language if request.language in LANGUAGES else "en"
            result = {**item, "language": target_language, "response_language": target_language, "source": "local glossary", "mode": "demo"}
            if target_language != "en":
                try:
                    translated = providers.translate_text(f"{item['definition']}\nExample: {item['example']}", target=target_language, source="en")
                except Exception:
                    translated = None
                if translated:
                    parts = translated["text"].split("Example:", 1)
                    result["definition"] = parts[0].strip()
                    if len(parts) == 2:
                        result["example"] = parts[1].strip()
                else:
                    result["response_language"] = "en"
                    result["language_fallback"] = True
            return result
    return {"term": request.term, "definition": "This term is not in the local demo glossary yet. Connect the explanation service to request a generated explanation.", "example": "No example is available in demo mode.", "language": request.language if request.language in LANGUAGES else "en", "response_language": "en", "language_fallback": request.language != "en", "source": "fallback", "mode": "demo"}

def _detect_navigation_intent(folded: str) -> tuple[str, str] | None:
    nav_verbs = ("open", "show", "see", "view", "go to", "take me", "navigate", "details", "detail", "खोलो", "दिखाओ", "जाओ")
    has_nav_cue = any(verb in folded for verb in nav_verbs)
    fund_match = resolve_mutual_fund_route(folded)
    if fund_match and (has_nav_cue or "mutual fund" in folded or "fund" in folded):
        return fund_match
    if has_nav_cue and ("mutual fund" in folded or "mutual funds" in folded):
        return ("Mutual Funds", "/mutual-funds")
    if has_nav_cue and any(word in folded for word in ("learn", "learning", "courses", "lessons", "curriculum")):
        return ("Learn", "/learn")
    if has_nav_cue and "portfolio" in folded and not any(
        q in folded for q in ("how is", "what is", "what's", "total", "p&l", "pnl", "best", "worst", "summary", "holdings", "value", "return", "add ", "buy ", "remove ", "delete ")
    ):
        return ("Portfolio", "/portfolio")
    if has_nav_cue and any(word in folded for word in ("screener", "stock screener")):
        return ("Stock Screener", "/screener")
    if has_nav_cue and any(word in folded for word in ("reliance", "ril")):
        return ("Reliance Industries", "/stock/RELIANCE")
    if has_nav_cue and any(word in folded for word in ("markets", "market quotes")):
        return ("Markets", "/markets")
    if any(phrase in folded for phrase in ("go home", "open home", "go to dashboard", "back to home", "back to dashboard")):
        return ("Home", "/home")
    return None


def _handle_local_portfolio_intent(
    normalized: str,
    folded: str,
    language: str,
    dictionary: dict[str, str],
    base: dict,
) -> dict | None:
    from fastapi import HTTPException as _HTTPException
    from app.portfolio.router import (
        HoldingRemoveRequest,
        HoldingUpsertRequest,
        _portfolio_summary,
        voice_remove_holding,
        voice_upsert_holding,
    )

    # 1. Remove holding: "remove WIPRO", "delete TCS from portfolio"
    remove_match = re.search(r"\b(?:remove|delete|drop)\s+([a-zA-Z&]+)\b", normalized, re.IGNORECASE)
    if remove_match:
        candidate = remove_match.group(1).strip().upper()
        symbol = resolve_symbol(candidate.casefold(), dictionary) or candidate
        try:
            res = voice_remove_holding(HoldingRemoveRequest(symbol=symbol))
            p = res["portfolio"]
            msg = (
                f"Removed {symbol} from your demo portfolio. "
                f"Updated portfolio value is ₹{p['total_value']:,.2f} with total P&L ₹{p['total_pnl']:,.2f} ({p['total_pnl_pct']}%). "
                "This is a demo update only and was not sent to any broker."
            )
            return response(
                "PORTFOLIO_UPDATED",
                msg,
                language,
                **base,
                ui_action="PORTFOLIO_UPDATED",
                action_type="PORTFOLIO_MUTATION",
                action_payload={"symbol": symbol},
            )
        except _HTTPException:
            return response("PORTFOLIO_QUERY", f"{symbol} was not found in your demo portfolio.", language, **base)

    # 2. Add/update holding: "add 5 TCS at 4200", "add 10 shares of INFY at ₹600"
    add_match = re.search(
        r"\b(?:add|buy)\s+(\d+)\s+(?:shares?\s+of\s+)?([a-zA-Z&]+)(?:\s+(?:at|@|for)\s*(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?))?",
        normalized,
        re.IGNORECASE,
    )
    if add_match and any(kw in folded for kw in ("add", "portfolio", "holding", " at ", "@")):
        units = int(add_match.group(1))
        raw_sym = add_match.group(2).strip().upper()
        symbol = resolve_symbol(raw_sym.casefold(), dictionary) or raw_sym
        price_str = add_match.group(3)
        if units > 0 and price_str:
            price = float(price_str)
            res = voice_upsert_holding(HoldingUpsertRequest(symbol=symbol, units=units, avg_price=price))
            h = res["holding"]
            p = res["portfolio"]
            action_word = "Updated" if res["action"] == "updated" else "Added"
            inv = h["units"] * h["avg_price"]
            cur = h["units"] * h["market_price"]
            h_pnl = cur - inv
            h_pnl_pct = (h_pnl / inv * 100) if inv else 0.0
            msg = (
                f"{action_word} {symbol} in your demo portfolio: {h['units']} units at avg ₹{h['avg_price']:,.2f}. "
                f"Total portfolio value is now ₹{p['total_value']:,.2f}. Demo only — not sent to any broker."
            )
            return response(
                "PORTFOLIO_UPDATED",
                msg,
                language,
                **base,
                ui_action="PORTFOLIO_UPDATED",
                action_type="PORTFOLIO_MUTATION",
                action_payload={**h, "pnl": round(h_pnl, 2), "pnl_pct": round(h_pnl_pct, 2)},
            )

    # 3. Portfolio queries
    is_portfolio_query = any(
        kw in folded
        for kw in ("portfolio", "holdings", "best stock", "worst stock", "top gainer", "top loser", "total p&l", "total pnl", "my stocks", "my shares")
    )
    if not is_portfolio_query:
        return None

    summary = _portfolio_summary()
    if any(kw in folded for kw in ("best", "top gainer", "highest return")):
        top = summary["top_gainers"][0] if summary["top_gainers"] else None
        if top:
            msg = f"Your best performing holding is {top['name']} ({top['symbol']}) at +{top['pnl_pct']:.2f}% (P&L: ₹{top['pnl']:,.2f}, {top['units']} units)."
            return response("PORTFOLIO_QUERY", msg, language, **base)
    if any(kw in folded for kw in ("worst", "top loser", "lowest return")):
        low = summary["top_losers"][0] if summary["top_losers"] else None
        if low:
            msg = f"Your lowest performing holding is {low['name']} ({low['symbol']}) at {low['pnl_pct']:.2f}% (P&L: ₹{low['pnl']:,.2f}, {low['units']} units)."
            return response("PORTFOLIO_QUERY", msg, language, **base)

    top_names = ", ".join(f"{h['symbol']} ({h['pnl_pct']:+.1f}%)" for h in summary["holdings"][:3])
    msg = (
        f"Your demo portfolio holds {summary['num_holdings']} stocks worth ₹{summary['total_value']:,.2f} "
        f"(invested ₹{summary['total_invested']:,.2f}). Total P&L is ₹{summary['total_pnl']:,.2f} ({summary['total_pnl_pct']:+.2f}%). "
        f"Largest positions: {top_names}."
    )
    return response("PORTFOLIO_QUERY", msg, language, **base, suggested_actions=[{"id": "OPEN_PORTFOLIO", "label": "Open portfolio"}])


NEGATIVE_WORDS = ("मत", "नहीं", "ना", "नको", "नाही", "नका", "ಬೇಡ", "ಬೇಡಿ", "નહીં", "નથી", "வேண்டாம்", "இல்லை", "செய்யாதே")


def _is_negated_trade(folded: str) -> bool:
    return bool(re.search(r"\b(do not|don't|not|never|cancel|mat|nahi|nahin|nako|naka|beda)\b", folded)) or any(
        word in folded for word in NEGATIVE_WORDS
    )


def _extract_local_intent(
    normalized: str,
    original: str,
    language: str,
    input_method: str,
    dictionary: dict[str, str],
    translation_path: str,
    allow_incomplete_trade: bool,
    db: Session | None = None,
    user: User | None = None,
) -> dict | None:
    folded = normalized.casefold()
    currencies = re.findall(r"(?:₹|rs\.?\s*)(\d[\d,]*(?:\.\d+)?)|\b(\d[\d,]*(?:\.\d+)?)\s*(?:rupees?|inr|रुपये|रुपया)\b", normalized, flags=re.IGNORECASE)
    base = {
        "original_text": original,
        "normalized_text": normalized,
        "input_method": input_method,
        "original_language": language,
        "translation_path": translation_path,
        "currency_values_inr": [float((a or b).replace(",", "")) for a, b in currencies],
    }

    live_ai_enabled = bool(providers.get_anthropic_key() or providers.get_pollinations_key())

    nav_match = _detect_navigation_intent(folded)
    if nav_match:
        label, route_target = nav_match
        return response(
            "UI_NAVIGATE",
            f"Opening {label} for you.",
            language,
            **base,
            ui_action="NAVIGATE",
            route_target=route_target,
            extracted_entities={"route_target": route_target, "label": label},
        )

    # Explain terms before broad research classification.
    searchable_text = re.sub(r"[^a-z0-9]", "", folded)
    for term in GLOSSARY:
        searchable_term = re.sub(r"[^a-z0-9]", "", term)
        pe_alias = term == "pe ratio" and bool(re.search(r"\b(?:p\s*/\s*e|p\s*e)\b", folded))
        if searchable_term in searchable_text or term.replace(" ", "-") in folded or pe_alias:
            item = explain(ExplainRequest(term=term, language=language))
            return response("EXPLAIN_TERM", f"{item['term']}: {item['definition']} {item['example']}", language, **base, extracted_entities={"term": item["term"]}, suggested_actions=[{"id": "LISTEN", "label": "Listen"}])

    if not live_ai_enabled:
        for query, answer in PREDEFINED.items():
            if query in folded:
                return response("STOCK_RESEARCH_PREDEFINED", answer, language, **base, sources=[{"label": "Local demo knowledge", "url": None, "timestamp": None}], extracted_entities={"query": query}, suggested_actions=[{"id": "MORE_DETAIL", "label": "More detail"}])

    side = next((side for word, side in ACTION_WORDS.items() if (re.search(rf"(?<![a-z0-9_]){re.escape(word)}(?![a-z0-9_])", folded) if word.isascii() else word in folded)), None)
    negated_trade = _is_negated_trade(folded)
    if not live_ai_enabled and "sector" in folded and any(term in folded for term in ("summary", "summarize", "overview", "sector")):
        answer = PREDEFINED.get("sector overview") or PREDEFINED.get("market overview") or "The IT sector includes software services, consulting, and technology products. This is a demo summary, not live market research."
        return response("STOCK_RESEARCH_PREDEFINED", answer, language, **base, sources=[{"label": "Local demo knowledge", "url": None, "timestamp": None}], extracted_entities={"query": "sector summary"})

    if side and negated_trade and len(re.findall(r"\d+", normalized)) >= 2:
        return response("TRADE_ORDER", "I heard conflicting trade instructions. Please state one clear side and quantity. No order was placed.", language, **base, requires_clarification=True, clarification_question="Should I prepare a buy or sell request, and for how many shares?", action_type="PREPARE_ORDER")

    if side and negated_trade:
        return response("GENERAL_QUERY", "No order was prepared because I heard a negated trade instruction.", language, **base)

    if side and not negated_trade:
        symbol = resolve_symbol(folded, dictionary)
        qtys = list(re.finditer(r"(?<!\w)(\d{1,15}(?:\.\d{1,15})?)\s*(?:shares?|units?|stocks?|शेयर(?:ों)?|षेअर्स?|शेअર્સ?|ಷೇರು(?:ಗಳನ್ನು|ಗಳು|ಗಳ)?|શેર(?:ને|ો)?|பங்குகள(?:ை)?|பங்குகள்)(?=$|\s|[,.;!?])", normalized, re.IGNORECASE))
        qty = qtys[0] if len(qtys) == 1 else None
        is_broker = any(tok in folded for tok in ("broker", "ब्रोकर", "sub-broker", "subbroker")) or any(
            tok in original.casefold() for tok in ("broker", "ब्रोकर", "sub-broker", "subbroker")
        )
        is_all = any(
            re.search(rf"(?<![a-z0-9_]){re.escape(tok)}(?![a-z0-9_])", folded) if tok.isascii() else tok in folded
            for tok in ("all", "sab", "saare", "poora", "pura", "entire", "सब", "सभी", "सारे", "पूरे", "पूरा")
        ) or any(
            tok in original.casefold()
            for tok in ("sab ", " sab", "saare", "सब", "सभी", "सारे")
        )
        if is_broker and symbol:
            parsed_qty = int(float(qty.group(1))) if (qty and float(qty.group(1)) > 0 and float(qty.group(1)).is_integer()) else None
            if parsed_qty is not None or (side == "SELL" and is_all):
                resolved_qty = parsed_qty
                if resolved_qty is None and is_all and db is not None and user is not None:
                    port = db.query(Portfolio).filter(Portfolio.user_id == user.id).first()
                    if port:
                        h = db.query(Holding).filter(Holding.portfolio_id == port.id, Holding.symbol == symbol).first()
                        if h and h.quantity > 0:
                            resolved_qty = int(h.quantity)
                qty_label = f"all {resolved_qty}" if (is_all and resolved_qty) else ("all" if is_all else str(resolved_qty))
                return response(
                    "BROKER_ORDER_REQUEST",
                    f"Prepared broker request to {side.lower()} {qty_label} shares of {symbol}. Confirm below to send it to your broker for approval.",
                    language,
                    **base,
                    action_type="SEND_TO_BROKER",
                    action_payload={
                        "symbol": symbol,
                        "side": side,
                        "quantity": resolved_qty,
                        "sell_all": bool(is_all and side == "SELL"),
                        "send_to_broker": True,
                    },
                    requires_approval=True,
                    extracted_entities={"symbol": symbol, "side": side, "quantity": resolved_qty, "sell_all": bool(is_all)},
                    suggested_actions=[{"id": "SEND_TO_BROKER", "label": "Send request to broker"}],
                )
        if symbol and qty and float(qty.group(1)) > 0 and float(qty.group(1)).is_integer():
            return response("TRADE_ORDER", f"Prepared {side.lower()} order for {int(float(qty.group(1)))} shares of {symbol}. Confirm below to place the order and update your portfolio.", language, **base, action_type="PREPARE_ORDER", action_payload={"symbol": symbol, "side": side, "quantity": int(float(qty.group(1)))}, requires_approval=True, extracted_entities={"symbol": symbol, "side": side, "quantity": int(float(qty.group(1)))}, suggested_actions=[{"id": "REVIEW_ORDER", "label": "Confirm & place order"}])
        if allow_incomplete_trade and not live_ai_enabled:
            return response("TRADE_ORDER", "I need an unambiguous stock and whole-share quantity before preparing an order. No order was placed.", language, **base, requires_clarification=True, clarification_question="Which stock and how many whole shares?", action_type="PREPARE_ORDER", extracted_entities={"symbol": symbol, "quantity": int(float(qty.group(1))) if qty else None, "side": side})

    if not live_ai_enabled:
        portfolio_reply = _handle_local_portfolio_intent(normalized, folded, language, dictionary, base)
        if portfolio_reply is not None:
            return portfolio_reply

    if any(word in folded for word in ("alert", "notify", "notification")):
        return response("PRICE_ALERT", "I can recognize an alert request, but alert creation is not connected in this AI slice. No alert was created.", language, **base, action_type="PREPARE_ALERT", requires_clarification=True, clarification_question="Which stock, price level and direction should the alert use?")

    if not live_ai_enabled and "overview" in folded and resolve_symbol(folded, dictionary):
        symbol = resolve_symbol(folded, dictionary)
        info = {"INFY": "Infosys Limited is an Indian IT services and consulting company.", "TCS": "Tata Consultancy Services is an Indian IT services and consulting company.", "RELIANCE": "Reliance Industries is an Indian conglomerate with energy, retail, telecom and other businesses.", "HDFCBANK": "HDFC Bank is an Indian banking and financial-services company."}
        return response("STOCK_RESEARCH_PREDEFINED", f"Demo company overview for {symbol}: {info.get(symbol, 'Company profile data is unavailable in this local overview.')}", language, **base, sources=[{"label": "Local demo knowledge", "url": None, "timestamp": None}], extracted_entities={"symbol": symbol})

    return None


@router.post("/api/assistant")
def assistant(
    request: AssistantRequest,
    http_request: Request,
    db: Session | None = Depends(get_db),
    user: User | None = Depends(get_optional_current_user),
):
    db_session = db if isinstance(db, Session) else None
    current_user = user if isinstance(user, User) else None
    enforce_rate_limit(http_request, "assistant", 30)
    original = request.text.strip()
    language = request.language if request.language in LANGUAGES else "en"
    normalized = normalize_numbers(original)

    # Demo mode must not fabricate assistant answers. Voice transcription and
    # playback are separate capabilities: typed text can proceed whenever an
    # LLM provider is configured, even if Nivesh or playback is unavailable.
    if not ((providers.get_anthropic_key() or "").strip() or (providers.get_pollinations_key() or "").strip()):
        return api_not_set_response(
            language,
            original_text=original,
            normalized_text=normalized,
            input_method=request.input_method,
            original_language=language,
            translation_path="none",
        )

    if not is_in_scope_query(original) and not is_in_scope_query(normalized):
        return out_of_scope_response(
            language,
            original_text=original,
            normalized_text=normalized,
            input_method=request.input_method,
            original_language=language,
            translation_path="none",
        )

    # Run voice-profile dictionary + multilingual keyword extraction before calling any translation API.
    local_path = "local-keyword-mapping" if language != "en" else "none"
    local_match = _extract_local_intent(
        normalized,
        original,
        language,
        request.input_method,
        request.dictionary,
        translation_path=local_path,
        allow_incomplete_trade=(language == "en"),
        db=db_session,
        user=current_user,
    )
    if local_match is not None:
        return local_match

    translation_path = "none"
    if language != "en":
        try:
            translated = providers.translate_text(original, target="en", source="auto")
        except Exception:
            translated = None
        if translated:
            candidate = normalize_numbers(translated["text"])
            numeric_pattern = r"\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?"
            original_numbers = [value.replace(",", "") for value in re.findall(numeric_pattern, normalized)]
            translated_numbers = [value.replace(",", "") for value in re.findall(numeric_pattern, candidate)]
            if original_numbers != translated_numbers:
                return response("GENERAL_QUERY", "The translation changed a number. Please restate the stock quantity or price in digits; no financial action was prepared.", language, original_text=original, normalized_text=candidate, input_method=request.input_method, requires_clarification=True, clarification_question="Please confirm the numbers exactly as digits.", translation_path="sarvam", translation_conflict=True)
            normalized = candidate
            translation_path = "sarvam"
        else:
            translation_path = "local-keyword-fallback"

        translated_match = _extract_local_intent(
            normalized,
            original,
            language,
            request.input_method,
            request.dictionary,
            translation_path=translation_path,
            allow_incomplete_trade=True,
            db=db_session,
            user=current_user,
        )
        if translated_match is not None:
            return translated_match

    folded = normalized.casefold()
    currencies = re.findall(r"(?:₹|rs\.?\s*)(\d[\d,]*(?:\.\d+)?)|\b(\d[\d,]*(?:\.\d+)?)\s*(?:rupees?|inr|रुपये|रुपया)\b", normalized, flags=re.IGNORECASE)
    base = {"original_text": original, "normalized_text": normalized, "input_method": request.input_method,
            "original_language": language, "translation_path": translation_path,
            "currency_values_inr": [float((a or b).replace(",", "")) for a, b in currencies]}

    if _learned_research_match(normalized) or any(word in folded for word in ("why", "today", "falling", "down", "movement", "announcement", "latest", "news", "week", "overview", "ratio", "ratios", "sector", "kyun", "क्यों", "गिर", "समाचार", "आज", "ಕಡಿಮ", "ಇಳಿಯ", "ಏಕೆ", "घट", "घसर", "குறை", "வீழ", "செய்தி", "пડ", "આજે", "કેમ", "સમાચાર")):
        agent_answer = run_agent(normalized, language, request.dictionary)
        if agent_answer:
            if set(agent_answer.get("used_tools", [])) & {"get_market_price", "get_stock_information", "search_market_news", "search_indian_market_news"}:
                _remember_research_query(original)
            return response(agent_answer.get("intent", "STOCK_RESEARCH_OPEN"), agent_answer["message"], language, **base, mode="integrated", data_label="Anthropic/Pollinations AI + Yahoo Finance / Indian RSS feeds; verify before use", ui_action=agent_answer.get("ui_action", "STAY"), route_target=agent_answer.get("route_target"), sources=agent_answer.get("sources", []), action_type=agent_answer.get("action_type"), action_payload=agent_answer.get("action_payload"), requires_approval=agent_answer.get("requires_approval",False), requires_clarification=agent_answer.get("requires_clarification",False), extracted_entities={"query": original})
        symbol = resolve_symbol(folded, request.dictionary)
        if symbol:
            try:
                snapshot = providers.market_snapshot(symbol)
                news = providers.market_news(symbol)
                if snapshot.get("available") or news.get("available"):
                    sources = []
                    if snapshot.get("available"):
                        sources.append({"label":"Yahoo Finance prototype quote","url":f"https://finance.yahoo.com/quote/{providers.resolve_provider_symbol(symbol)}","timestamp":snapshot.get("data_timestamp")})
                    sources.extend({"label":article.get("publisher"),"url":article.get("url"),"timestamp":article.get("published_at")} for article in news.get("articles", []) if article.get("url"))
                    parts = []
                    if snapshot.get("available"):
                        parts.append(f"{symbol} was last reported at {snapshot['price']:.2f}, {snapshot['change_percent']:+.2f}% versus the previous close (data timestamp {snapshot['data_timestamp']}).")
                    if news.get("articles"):
                        parts.append("Recent headlines: " + "; ".join(article["title"] for article in news["articles"][:3] if article.get("title")))
                    parts.append("These sources do not establish a cause for the price move.")
                    return response("STOCK_RESEARCH_OPEN", " ".join(parts), language, **base, mode="integrated", sources=sources, data_label="Yahoo Finance + Indian financial RSS; not exchange-authoritative", extracted_entities={"symbol":symbol})
            except Exception:
                pass
        else:
            try:
                rss_news = providers.indian_market_news(normalized, limit=5)
                if rss_news.get("available"):
                    sources = [{"label": article.get("publisher"), "url": article.get("url"), "timestamp": article.get("published_at")} for article in rss_news.get("articles", []) if article.get("url")]
                    headlines = "; ".join(article["title"] for article in rss_news["articles"][:3] if article.get("title"))
                    return response("STOCK_RESEARCH_OPEN", f"Recent Indian market headlines: {headlines}. Verify source articles for full context.", language, **base, mode="integrated", sources=sources, data_label=rss_news.get("data_label", "Indian financial RSS feeds"), extracted_entities={"query": original})
            except Exception:
                pass
        return api_not_set_response(language, **base)

    agent_answer = run_agent(normalized, language, request.dictionary)
    if agent_answer:
        if set(agent_answer.get("used_tools", [])) & {"get_market_price", "get_stock_information", "search_market_news", "search_indian_market_news"}:
            _remember_research_query(original)
        suggested = [{"id": "REVIEW_ORDER", "label": "Confirm & place order"}] if agent_answer.get("action_type") == "PREPARE_ORDER" else []
        return response(agent_answer.get("intent", "AI_RESPONSE"), agent_answer["message"], language, **base, mode="integrated", data_label="Anthropic/Pollinations AI + Yahoo Finance / Indian RSS feeds; verify before use", ui_action=agent_answer.get("ui_action", "STAY"), route_target=agent_answer.get("route_target"), sources=agent_answer.get("sources", []), action_type=agent_answer.get("action_type"), action_payload=agent_answer.get("action_payload"), requires_approval=agent_answer.get("requires_approval",False), requires_clarification=agent_answer.get("requires_clarification",False), suggested_actions=suggested, extracted_entities={})

    portfolio_reply = _handle_local_portfolio_intent(normalized, folded, language, request.dictionary, base)
    if portfolio_reply is not None:
        return portfolio_reply

    side = next((s for word, s in ACTION_WORDS.items() if (re.search(rf"(?<![a-z0-9_]){re.escape(word)}(?![a-z0-9_])", folded) if word.isascii() else word in folded)), None)
    if side and not _is_negated_trade(folded):
        return response("TRADE_ORDER", "I need an unambiguous stock and whole-share quantity before preparing an order. No order was placed.", language, **base, requires_clarification=True, clarification_question="Which stock and how many whole shares?", action_type="PREPARE_ORDER", extracted_entities={"symbol": resolve_symbol(folded, request.dictionary), "quantity": None, "side": side})

    return response("GENERAL_QUERY", "I could not get a response from the assistant model for that question. Please check the AI provider configuration and try again. Current market claims require retrieved source data.", language, **base, suggested_actions=[{"id": "PREDEFINED_RESEARCH", "label": "Browse predefined queries"}])

@router.post("/api/assistant/message")
def assistant_message(payload: AssistantMessageRequest, http_request: Request):
    """Keep the incoming dashboard contract while serving the AI voice handler."""
    return assistant(AssistantRequest(text=payload.message, language=payload.language), http_request)
