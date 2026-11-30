from __future__ import annotations

import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app import providers
from app.core.config import settings
from app.core.db import SessionLocal
from app.core.models import LiveQuoteCache, MarketSymbol, ScreenerStockCache
from app.market.indicators import calculate_screener_metrics

logger = logging.getLogger("tradeflow.market_cache")

CACHE_TTL_SECONDS = 300  # 5 minutes

SCREENER_TICKERS = [
    "RELIANCE", "HDFCBANK", "BHARTIARTL", "JIOFIN", "ICICIBANK", "SBIN",
    "TCS", "BAJFINANCE", "LT", "LICI", "KOTAKBANK", "HINDUNILVR",
    "SUNPHARMA", "ITC", "ADANIENT", "AXISBANK", "WIPRO", "INFY",
    "POWERGRID", "NTPC", "NESTLEIND", "ONGC", "COALINDIA", "TATAMOTORS",
    "M&M", "MARUTI", "HCLTECH", "TITAN", "BAJAJFINSV", "ULTRACEMCO",
    "DRREDDY", "CIPLA", "APOLLOHOSP", "INDUSINDBK", "GODREJCP",
    "PIDILITIND", "SIEMENS", "DABUR", "ZOMATO", "NYKAA",
    "ADANIPORTS", "JSWSTEEL", "TATASTEEL", "HINDALCO", "VEDL",
    "BPCL", "IOC", "GAIL", "HPCL", "SAIL",
]

_screener_lock = threading.Lock()
_screener_refreshing = False
_screener_last_attempt: float = 0.0

_quotes_lock = threading.Lock()
_quotes_refreshing = False
_quotes_last_attempt: float = 0.0


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def mock_screener_data() -> list[dict[str, Any]]:
    mock = [
        ("RELIANCE", "Reliance Industries Ltd", "Oil & Gas Refining & Marketing", "Energy", 1071008.80, 1382.60, 23.16, 15.70, 0.97, 18.5, 2.3),
        ("HDFCBANK", "HDFC Bank Limited", "Private Banks", "Financial Services", 1323054.43, 857.25, 17.40, 24.29, 0.55, 17.2, 2.8),
        ("BHARTIARTL", "Bharti Airtel Ltd", "Telecom Services", "Communication", 1290224.03, 2067.90, 44.10, 7.92, -1.85, 11.4, 5.1),
        ("ICICIBANK", "ICICI Bank Limited", "Private Banks", "Financial Services", 1144990.24, 1593.40, 21.12, 13.74, -1.09, 18.9, 3.1),
        ("SBIN", "State Bank of India", "Public Banks", "Financial Services", 1037445.88, 1123.90, 12.80, 17.21, -1.12, 14.2, 1.7),
        ("TCS", "Tata Consultancy Services Ltd", "IT Services & Consulting", "Technology", 930753.01, 2572.50, 17.69, 2.32, -2.57, 46.5, 12.4),
        ("BAJFINANCE", "Bajaj Finance Limited", "Consumer Finance", "Financial Services", 681509.43, 1080.00, 35.63, 17.90, -1.63, 22.1, 7.3),
        ("LT", "Larsen and Toubro Ltd", "Construction & Engineering", "Industrials", 565295.12, 4100.50, 32.57, 11.69, 0.57, 15.3, 4.2),
        ("KOTAKBANK", "Kotak Mahindra Bank Limited", "Private Banks", "Financial Services", 383000.00, 1930.00, 18.5, 11.2, 0.3, 14.1, 2.6),
        ("HINDUNILVR", "Hindustan Unilever Limited", "FMCG", "Consumer Defensive", 580000.00, 2470.00, 55.2, 2.1, -0.4, 83.2, 10.5),
    ]
    return [
        {
            "symbol": s,
            "name": n,
            "sub_sector": ss,
            "sector": sec,
            "market_cap_cr": mc,
            "close_price": cp,
            "pe_ratio": pe,
            "return_1m": r1m,
            "return_1d": r1d,
            "return_52w": None,
            "volume_1d": None,
            "volume_1w_diff": None,
            "price_history": [],
            "rsi_14": None,
            "macd_histogram": None,
            "roe": roe,
            "pb_ratio": pb,
        }
        for s, n, ss, sec, mc, cp, pe, r1m, r1d, roe, pb in mock
    ]


def _fetch_single_screener_ticker(base: str) -> dict[str, Any]:
    import yfinance as yf

    ns = f"{base}.NS"
    try:
        ticker = yf.Ticker(ns)
        info = ticker.info or {}

        name = info.get("longName") or info.get("shortName") or base
        sector = info.get("sector") or "—"
        industry = info.get("industry") or "—"
        market_cap = info.get("marketCap")
        close_price = info.get("currentPrice") or info.get("previousClose") or info.get("regularMarketPrice")
        pe = info.get("trailingPE")
        pb = info.get("priceToBook")
        roe_raw = info.get("returnOnEquity")
        roe = round(roe_raw * 100, 2) if roe_raw is not None else None

        try:
            hist = ticker.history(period="1y", interval="1d", auto_adjust=True)
            metrics = calculate_screener_metrics(hist)
        except Exception:
            metrics = calculate_screener_metrics([])

        market_cap_cr = round(market_cap / 1e7, 2) if market_cap else None

        return {
            "symbol": base,
            "name": name,
            "sub_sector": industry,
            "sector": sector,
            "market_cap_cr": market_cap_cr,
            "close_price": round(close_price, 2) if close_price else None,
            "pe_ratio": round(pe, 2) if pe else None,
            "roe": roe,
            "pb_ratio": round(pb, 2) if pb else None,
            **metrics,
        }
    except Exception:
        return {
            "symbol": base,
            "name": base,
            "sub_sector": "—",
            "sector": "—",
            "market_cap_cr": None,
            "close_price": None,
            "pe_ratio": None,
            "return_1m": None,
            "return_1d": None,
            "return_52w": None,
            "volume_1d": None,
            "volume_1w_diff": None,
            "price_history": [],
            "rsi_14": None,
            "macd_histogram": None,
            "roe": None,
            "pb_ratio": None,
        }


def fetch_screener_data() -> list[dict[str, Any]]:
    """Fetch fundamentals for all screener tickers from yfinance in parallel."""
    try:
        import yfinance  # noqa: F401
    except ImportError:
        return mock_screener_data()

    ordered: dict[str, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(_fetch_single_screener_ticker, sym): sym for sym in SCREENER_TICKERS}
        for future in as_completed(futures):
            sym = futures[future]
            try:
                ordered[sym] = future.result()
            except Exception:
                ordered[sym] = _fetch_single_screener_ticker_fallback(sym)

    return [ordered[sym] for sym in SCREENER_TICKERS if sym in ordered]


def _fetch_single_screener_ticker_fallback(base: str) -> dict[str, Any]:
    return {
        "symbol": base,
        "name": base,
        "sub_sector": "—",
        "sector": "—",
        "market_cap_cr": None,
        "close_price": None,
        "pe_ratio": None,
        "return_1m": None,
        "return_1d": None,
        "return_52w": None,
        "volume_1d": None,
        "volume_1w_diff": None,
        "price_history": [],
        "rsi_14": None,
        "macd_histogram": None,
        "roe": None,
        "pb_ratio": None,
    }


def upsert_screener_rows(db: Session, rows: list[dict[str, Any]], *, is_live: bool) -> None:
    now = datetime.now(timezone.utc)
    existing = {r.symbol: r for r in db.query(ScreenerStockCache).all()}
    for item in rows:
        sym = item["symbol"]
        # Do not overwrite an existing valid row with an empty failed yFinance stub
        if is_live and item.get("close_price") is None and sym in existing:
            continue
        payload = json.dumps(item)
        row = existing.get(sym)
        if row:
            row.name = item.get("name") or sym
            row.sub_sector = item.get("sub_sector") or "—"
            row.sector = item.get("sector") or "—"
            row.payload_json = payload
            row.is_live = is_live
            row.updated_at = now
        else:
            db.add(
                ScreenerStockCache(
                    symbol=sym,
                    name=item.get("name") or sym,
                    sub_sector=item.get("sub_sector") or "—",
                    sector=item.get("sector") or "—",
                    payload_json=payload,
                    is_live=is_live,
                    updated_at=now,
                )
            )
    db.commit()


def upsert_live_quotes(db: Session, quotes: list[dict[str, Any]], *, is_live: bool) -> None:
    now = datetime.now(timezone.utc)
    existing = {r.symbol: r for r in db.query(LiveQuoteCache).all()}
    symbols_map = {m.symbol: m for m in db.query(MarketSymbol).all()}

    for quote in quotes:
        sym = str(quote.get("symbol") or "").upper().strip()
        if not sym:
            continue
        payload = json.dumps(quote)
        row = existing.get(sym)
        if row:
            row.payload_json = payload
            row.is_live = is_live
            row.updated_at = now
        else:
            db.add(
                LiveQuoteCache(
                    symbol=sym,
                    payload_json=payload,
                    is_live=is_live,
                    updated_at=now,
                )
            )
        if is_live and sym in symbols_map and quote.get("price") is not None:
            symbols_map[sym].current_price = Decimal(str(round(float(quote["price"]), 2)))
            symbols_map[sym].updated_at = now

    db.commit()


def seed_market_caches(db: Session) -> None:
    """Populate Postgres caches immediately from seed data if empty."""
    if db.query(ScreenerStockCache).count() == 0:
        upsert_screener_rows(db, mock_screener_data(), is_live=False)

    if db.query(LiveQuoteCache).count() == 0:
        market_rows = db.query(MarketSymbol).all()
        initial_quotes: list[dict[str, Any]] = []
        for row in market_rows:
            price = float(row.current_price)
            prev_close = float(row.prev_close)
            change = round(price - prev_close, 2)
            change_pct = round((change / prev_close) * 100, 2) if prev_close else None
            initial_quotes.append({
                "available": True,
                "symbol": row.symbol,
                "provider_symbol": f"{row.symbol}.NS",
                "price": price,
                "previous_close": prev_close,
                "change": change,
                "change_percent": change_pct,
                "currency": "INR",
                "data_timestamp": _ensure_utc(row.updated_at).isoformat(),
            })
        if initial_quotes:
            upsert_live_quotes(db, initial_quotes, is_live=False)


def get_cached_screener_stocks(db: Session) -> tuple[list[dict[str, Any]], datetime | None, bool]:
    rows = db.query(ScreenerStockCache).all()
    if not rows:
        return [], None, True

    parsed: list[dict[str, Any]] = []
    latest_ts: datetime | None = None
    any_live = False

    for row in rows:
        try:
            parsed.append(json.loads(row.payload_json))
        except Exception:
            continue
        ts = _ensure_utc(row.updated_at)
        if latest_ts is None or ts > latest_ts:
            latest_ts = ts
        if row.is_live:
            any_live = True

    now = datetime.now(timezone.utc)
    is_stale = (
        not any_live
        or latest_ts is None
        or (now - latest_ts).total_seconds() > CACHE_TTL_SECONDS
    )
    return parsed, latest_ts, is_stale


def get_cached_live_quotes(
    db: Session, symbols: list[str] | None = None
) -> tuple[list[dict[str, Any]], datetime | None, bool]:
    target = [s.upper().strip() for s in symbols if s.strip()] if symbols else list(providers.DEFAULT_MARKET_SYMBOLS)
    rows = db.query(LiveQuoteCache).filter(LiveQuoteCache.symbol.in_(target)).all()
    by_sym = {r.symbol: r for r in rows}

    quotes: list[dict[str, Any]] = []
    latest_ts: datetime | None = None
    all_live = len(by_sym) == len(target) and len(target) > 0

    for sym in target:
        row = by_sym.get(sym)
        if not row:
            all_live = False
            continue
        try:
            quotes.append(json.loads(row.payload_json))
        except Exception:
            continue
        ts = _ensure_utc(row.updated_at)
        if latest_ts is None or ts > latest_ts:
            latest_ts = ts
        if not row.is_live:
            all_live = False

    now = datetime.now(timezone.utc)
    is_stale = (
        not all_live
        or latest_ts is None
        or (now - latest_ts).total_seconds() > CACHE_TTL_SECONDS
    )
    return quotes, latest_ts, is_stale


def is_screener_refreshing() -> bool:
    return _screener_refreshing


def is_live_quotes_refreshing() -> bool:
    return _quotes_refreshing


def refresh_screener_cache_sync() -> None:
    global _screener_refreshing, _screener_last_attempt
    if not _screener_lock.acquire(blocking=False):
        return
    try:
        _screener_refreshing = True
        _screener_last_attempt = datetime.now(timezone.utc).timestamp()
        data = fetch_screener_data()
        if data:
            db = SessionLocal()
            try:
                upsert_screener_rows(db, data, is_live=True)
            finally:
                db.close()
    except Exception:
        logger.exception("Background screener refresh failed")
    finally:
        _screener_refreshing = False
        _screener_lock.release()


def refresh_live_quotes_cache_sync(symbols: list[str] | None = None) -> None:
    global _quotes_refreshing, _quotes_last_attempt
    if not _quotes_lock.acquire(blocking=False):
        return
    try:
        _quotes_refreshing = True
        _quotes_last_attempt = datetime.now(timezone.utc).timestamp()
        payload = providers.market_quotes(symbols)
        quotes = payload.get("quotes") or []
        if quotes:
            db = SessionLocal()
            try:
                upsert_live_quotes(db, quotes, is_live=True)
            finally:
                db.close()
    except Exception:
        logger.exception("Background live quotes refresh failed")
    finally:
        _quotes_refreshing = False
        _quotes_lock.release()


def trigger_screener_refresh(force: bool = False) -> bool:
    if not settings.ENABLE_YFINANCE:
        return False
    if _screener_refreshing:
        return True
    now_ts = datetime.now(timezone.utc).timestamp()
    # Avoid tight retry loops if a previous attempt just ran within 30s unless forced
    if not force and (now_ts - _screener_last_attempt) < 30:
        return False
    thread = threading.Thread(target=refresh_screener_cache_sync, daemon=True)
    thread.start()
    return True


def trigger_live_quotes_refresh(symbols: list[str] | None = None, force: bool = False) -> bool:
    if not settings.ENABLE_YFINANCE:
        return False
    if _quotes_refreshing:
        return True
    now_ts = datetime.now(timezone.utc).timestamp()
    if not force and (now_ts - _quotes_last_attempt) < 30:
        return False
    thread = threading.Thread(target=refresh_live_quotes_cache_sync, args=(symbols,), daemon=True)
    thread.start()
    return True
