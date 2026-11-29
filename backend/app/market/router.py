from datetime import datetime, timezone
import time
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from app.core.db import get_db
from app.core.models import User
from app.auth.deps import get_current_user, require_csrf
from app.market.schemas import (
    IndexQuote, StockQuoteResponse, StockHistoryResponse, WatchlistAddRequest, WatchlistItemResponse
)
from app.market.service import (
    get_indices, get_stock_quote, list_all_stocks, get_stock_history,
    get_user_watchlist, add_watchlist_symbol, remove_watchlist_symbol
)
from app.market.indicators import calculate_screener_metrics
from app import providers

router = APIRouter(tags=["market"])


@router.get("/api/market/live")
def read_live_market(symbols: str | None = Query(None, description="Comma-separated NSE symbols")):
    requested = [item.strip().upper() for item in symbols.split(",") if item.strip()] if symbols else None
    return providers.market_quotes(requested)


@router.get("/api/market/indices", response_model=list[IndexQuote])
def read_indices():
    return get_indices()


@router.get("/api/market/stocks", response_model=list[StockQuoteResponse])
def read_all_stocks(db: Session = Depends(get_db)):
    return list_all_stocks(db)


@router.get("/api/market/stocks/{symbol}", response_model=StockQuoteResponse)
def read_stock(symbol: str, db: Session = Depends(get_db)):
    quote = get_stock_quote(db, symbol)
    if not quote:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Symbol '{symbol}' not found")
    return quote


@router.get("/api/market/stocks/{symbol}/history", response_model=StockHistoryResponse)
def read_stock_history(
    symbol: str,
    range: str = Query("1M", pattern="^(1D|1W|1M|6M|1Y)$"),
    db: Session = Depends(get_db),
):
    quote = get_stock_quote(db, symbol)
    if not quote:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Symbol '{symbol}' not found")
    candles = get_stock_history(db, symbol, range)
    return StockHistoryResponse(
        symbol=quote.symbol,
        range=range,
        source=quote.price.source,
        as_of=datetime.now(timezone.utc),
        candles=candles,
    )


@router.get("/api/watchlist", response_model=list[WatchlistItemResponse])
def read_watchlist(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return get_user_watchlist(db, user.id)


@router.post("/api/watchlist", response_model=list[WatchlistItemResponse])
def add_watchlist(
    payload: WatchlistAddRequest,
    user: User = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    try:
        return add_watchlist_symbol(db, user.id, payload.symbol)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.delete("/api/watchlist/{symbol}", response_model=list[WatchlistItemResponse])
def delete_watchlist(
    symbol: str,
    user: User = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    return remove_watchlist_symbol(db, user.id, symbol)


# ──────────────────────────────────────────────
# Stock Screener  –  /api/screener/stocks
# ──────────────────────────────────────────────

_SCREENER_TICKERS = [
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

# In-memory cache: { 'data': [...], 'ts': float }
_SCREENER_CACHE: dict = {}
_SCREENER_TTL = 300  # 5 minutes


def _fetch_screener_data() -> list[dict]:
    """Fetch fundamentals for all screener tickers from yfinance."""
    try:
        import yfinance as yf
    except ImportError:
        return _mock_screener_data()

    results = []
    ns_tickers = [t + ".NS" for t in _SCREENER_TICKERS]

    for base, ns in zip(_SCREENER_TICKERS, ns_tickers):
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

            # Compute returns from price history
            metrics: dict[str, Any] = {}
            try:
                hist = ticker.history(period="1y", interval="1d", auto_adjust=True)
                metrics = calculate_screener_metrics(hist)
            except Exception:
                metrics = calculate_screener_metrics([])

            market_cap_cr = round(market_cap / 1e7, 2) if market_cap else None

            results.append({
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
            })
        except Exception:
            results.append({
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
            })

    return results


def _mock_screener_data() -> list[dict]:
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
        {"symbol": s, "name": n, "sub_sector": ss, "sector": sec,
         "market_cap_cr": mc, "close_price": cp, "pe_ratio": pe,
         "return_1m": r1m, "return_1d": r1d, "return_52w": None,
         "volume_1d": None, "volume_1w_diff": None, "price_history": [],
         "rsi_14": None, "macd_histogram": None, "roe": roe, "pb_ratio": pb}
        for s, n, ss, sec, mc, cp, pe, r1m, r1d, roe, pb in mock
    ]


@router.get("/api/screener/stocks")
def screener_stocks(
    sector: Optional[str] = Query(None),
    market_cap_min: Optional[float] = Query(None),
    market_cap_max: Optional[float] = Query(None),
    pe_max: Optional[float] = Query(None),
    sort_by: str = Query("market_cap_cr"),
    sort_dir: str = Query("desc"),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
):
    global _SCREENER_CACHE

    now = time.time()
    if not _SCREENER_CACHE or (now - _SCREENER_CACHE.get("ts", 0)) > _SCREENER_TTL:
        _SCREENER_CACHE = {"data": _fetch_screener_data(), "ts": now}

    data = _SCREENER_CACHE["data"]

    # Filtering
    if sector:
        data = [r for r in data if r["sector"].lower() == sector.lower()]
    if market_cap_min is not None:
        data = [r for r in data if r["market_cap_cr"] is not None and r["market_cap_cr"] >= market_cap_min]
    if market_cap_max is not None:
        data = [r for r in data if r["market_cap_cr"] is not None and r["market_cap_cr"] <= market_cap_max]
    if pe_max is not None:
        data = [r for r in data if r["pe_ratio"] is not None and r["pe_ratio"] <= pe_max]

    # Sorting
    reverse = sort_dir.lower() == "desc"
    sort_key = sort_by if sort_by in ("market_cap_cr", "close_price", "pe_ratio", "return_1m", "return_1d", "roe", "pb_ratio") else "market_cap_cr"
    data = sorted(data, key=lambda r: (r[sort_key] is None, r[sort_key] or 0), reverse=reverse)

    total = len(data)
    start = (page - 1) * per_page
    page_data = data[start: start + per_page]

    as_of = datetime.fromtimestamp(_SCREENER_CACHE["ts"], tz=timezone.utc).isoformat()

    return {
        "results": page_data,
        "total": total,
        "page": page,
        "per_page": per_page,
        "as_of": as_of,
    }
