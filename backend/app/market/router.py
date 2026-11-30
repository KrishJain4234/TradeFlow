from datetime import datetime, timezone
from typing import Optional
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
from app.market.cache import (
    get_cached_live_quotes,
    get_cached_screener_stocks,
    is_live_quotes_refreshing,
    is_screener_refreshing,
    seed_market_caches,
    trigger_live_quotes_refresh,
    trigger_screener_refresh,
)
from app import providers

router = APIRouter(tags=["market"])


@router.get("/api/market/live")
def read_live_market(
    symbols: str | None = Query(None, description="Comma-separated NSE symbols"),
    refresh: bool = Query(False, description="Trigger background live refresh from yFinance"),
    db: Session = Depends(get_db),
):
    requested = [item.strip().upper() for item in symbols.split(",") if item.strip()] if symbols else None
    quotes, latest_ts, is_stale = get_cached_live_quotes(db, requested)
    if not quotes and not requested:
        seed_market_caches(db)
        quotes, latest_ts, is_stale = get_cached_live_quotes(db, requested)

    if refresh or is_stale:
        trigger_live_quotes_refresh(requested, force=refresh)

    return {
        "provider": "yfinance",
        "upstox_ready": True,
        "quotes": quotes,
        "errors": [],
        "data_label": "Yahoo Finance prototype data; verify before use",
        "retrieved_at": (latest_ts or datetime.now(timezone.utc)).isoformat(),
        "refreshing": is_live_quotes_refreshing(),
        "cache_hit": True,
    }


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
    refresh: bool = Query(False),
    db: Session = Depends(get_db),
):
    data, latest_ts, is_stale = get_cached_screener_stocks(db)
    if not data:
        seed_market_caches(db)
        data, latest_ts, is_stale = get_cached_screener_stocks(db)

    if refresh or is_stale:
        trigger_screener_refresh(force=refresh)

    # Filtering
    if sector:
        data = [r for r in data if (r.get("sector") or "").lower() == sector.lower()]
    if market_cap_min is not None:
        data = [r for r in data if r.get("market_cap_cr") is not None and r["market_cap_cr"] >= market_cap_min]
    if market_cap_max is not None:
        data = [r for r in data if r.get("market_cap_cr") is not None and r["market_cap_cr"] <= market_cap_max]
    if pe_max is not None:
        data = [r for r in data if r.get("pe_ratio") is not None and r["pe_ratio"] <= pe_max]

    # Sorting
    reverse = sort_dir.lower() == "desc"
    sort_key = sort_by if sort_by in ("market_cap_cr", "close_price", "pe_ratio", "return_1m", "return_1d", "roe", "pb_ratio") else "market_cap_cr"
    data = sorted(data, key=lambda r: (r.get(sort_key) is None, r.get(sort_key) or 0), reverse=reverse)

    total = len(data)
    start = (page - 1) * per_page
    page_data = data[start: start + per_page]

    as_of = (latest_ts or datetime.now(timezone.utc)).isoformat()

    return {
        "results": page_data,
        "total": total,
        "page": page,
        "per_page": per_page,
        "as_of": as_of,
        "refreshing": is_screener_refreshing(),
        "cache_hit": True,
    }
