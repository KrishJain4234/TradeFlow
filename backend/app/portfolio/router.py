from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.core.db import get_db
from app.core.models import User
from app.auth.deps import get_current_user, get_optional_current_user
from app.auth.hands_free import is_authorized as hands_free_authorized
from app.portfolio.schemas import PortfolioResponse
from app.portfolio.service import get_user_portfolio

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])


@router.get("", response_model=PortfolioResponse)
def read_portfolio(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return get_user_portfolio(db, user.id)


# ──────────────────────────────────────────────────────────────
#  Voice Portfolio Store  (in-memory, demo session)
#  Mirrors portfolioData.ts so the AI agent can read/update it
# ──────────────────────────────────────────────────────────────

_DEFAULT_HOLDINGS: list[dict] = [
    {"symbol": "HDFCBANK",   "name": "HDFC Bank",                "sector": "Banking & Finance",      "units": 24,  "avg_price": 1853.33, "market_price": 2010.00},
    {"symbol": "ICICIBANK",  "name": "ICICI Bank",               "sector": "Banking & Finance",      "units": 18,  "avg_price": 1011.22, "market_price": 1436.67},
    {"symbol": "SBIN",       "name": "State Bank of India",      "sector": "Banking & Finance",      "units": 30,  "avg_price": 622.40,  "market_price": 791.00},
    {"symbol": "TCS",        "name": "Tata Consultancy Services","sector": "Information Technology", "units": 4,   "avg_price": 3680.00, "market_price": 4250.00},
    {"symbol": "INFY",       "name": "Infosys",                  "sector": "Information Technology", "units": 40,  "avg_price": 573.68,  "market_price": 566.00},
    {"symbol": "WIPRO",      "name": "Wipro",                    "sector": "Information Technology", "units": 50,  "avg_price": 420.10,  "market_price": 480.60},
    {"symbol": "RELIANCE",   "name": "Reliance Industries",      "sector": "Oil & Energy",           "units": 20,  "avg_price": 1669.55, "market_price": 1741.00},
    {"symbol": "SUNPHARMA",  "name": "Sun Pharma",               "sector": "Pharmaceuticals",        "units": 22,  "avg_price": 1120.50, "market_price": 1340.00},
    {"symbol": "DRREDDY",    "name": "Dr. Reddy's",              "sector": "Pharmaceuticals",        "units": 8,   "avg_price": 5230.00, "market_price": 5810.00},
    {"symbol": "HINDUNILVR", "name": "Hindustan Unilever",       "sector": "FMCG",                   "units": 12,  "avg_price": 2460.00, "market_price": 2310.00},
    {"symbol": "TATAMOTORS", "name": "Tata Motors",              "sector": "Automobile",             "units": 60,  "avg_price": 620.80,  "market_price": 950.00},
    {"symbol": "MARUTI",     "name": "Maruti Suzuki",            "sector": "Automobile",             "units": 3,   "avg_price": 10200.00,"market_price": 11800.00},
]

import copy as _copy
_voice_holdings: list[dict] = _copy.deepcopy(_DEFAULT_HOLDINGS)


def _get_holding(symbol: str) -> Optional[dict]:
    sym = symbol.strip().upper()
    return next((h for h in _voice_holdings if h["symbol"] == sym), None)


def _portfolio_summary() -> dict:
    total_invested = sum(h["units"] * h["avg_price"] for h in _voice_holdings)
    total_value = sum(h["units"] * h["market_price"] for h in _voice_holdings)
    pnl = total_value - total_invested
    pnl_pct = (pnl / total_invested * 100) if total_invested else 0

    holdings_out = []
    for h in _voice_holdings:
        inv = h["units"] * h["avg_price"]
        cur = h["units"] * h["market_price"]
        h_pnl = cur - inv
        h_pnl_pct = (h_pnl / inv * 100) if inv else 0
        holdings_out.append({
            "symbol": h["symbol"],
            "name": h["name"],
            "sector": h["sector"],
            "units": h["units"],
            "avg_price": round(h["avg_price"], 2),
            "market_price": round(h["market_price"], 2),
            "current_value": round(cur, 2),
            "invested": round(inv, 2),
            "pnl": round(h_pnl, 2),
            "pnl_pct": round(h_pnl_pct, 2),
        })

    holdings_out_sorted = sorted(holdings_out, key=lambda x: x["current_value"], reverse=True)
    return {
        "total_invested": round(total_invested, 2),
        "total_value": round(total_value, 2),
        "total_pnl": round(pnl, 2),
        "total_pnl_pct": round(pnl_pct, 2),
        "num_holdings": len(_voice_holdings),
        "holdings": holdings_out_sorted,
        "top_gainers": sorted(holdings_out, key=lambda x: x["pnl_pct"], reverse=True)[:3],
        "top_losers":  sorted(holdings_out, key=lambda x: x["pnl_pct"])[:3],
    }


# ── Voice endpoints ────────────────────────────────────────────

@router.get("/voice/summary")
def voice_portfolio_summary():
    """Return full portfolio summary for the AI agent tool."""
    return _portfolio_summary()


class HoldingUpsertRequest(BaseModel):
    symbol: str
    name: Optional[str] = None
    sector: Optional[str] = None
    units: int
    avg_price: float
    market_price: Optional[float] = None


class HoldingRemoveRequest(BaseModel):
    symbol: str


class VoiceOrderRequest(BaseModel):
    symbol: str
    side: str
    quantity: int
    order_type: Optional[str] = "MARKET"
    price: Optional[float] = None
    hands_free: bool = False
    hands_free_confirmation: bool = False


@router.post("/voice/upsert")
def voice_upsert_holding(req: HoldingUpsertRequest):
    """Add or update a holding (voice command – demo only, not persisted to DB)."""
    global _voice_holdings
    sym = req.symbol.strip().upper()
    existing = _get_holding(sym)
    if existing:
        # Weighted-average on add; full replace on explicit set
        old_units = existing["units"]
        old_avg = existing["avg_price"]
        new_units = req.units
        new_avg = req.avg_price
        merged_units = old_units + new_units
        merged_avg = ((old_units * old_avg) + (new_units * new_avg)) / merged_units
        existing["units"] = merged_units
        existing["avg_price"] = round(merged_avg, 2)
        if req.market_price:
            existing["market_price"] = req.market_price
        if req.name:
            existing["name"] = req.name
        if req.sector:
            existing["sector"] = req.sector
        return {"action": "updated", "holding": existing, "portfolio": _portfolio_summary()}
    else:
        new_h = {
            "symbol": sym,
            "name": req.name or sym,
            "sector": req.sector or "Other",
            "units": req.units,
            "avg_price": req.avg_price,
            "market_price": req.market_price or req.avg_price,
        }
        _voice_holdings.append(new_h)
        return {"action": "added", "holding": new_h, "portfolio": _portfolio_summary()}


@router.post("/voice/remove")
def voice_remove_holding(req: HoldingRemoveRequest):
    """Remove a holding by symbol (voice command – demo only)."""
    global _voice_holdings
    sym = req.symbol.strip().upper()
    before = len(_voice_holdings)
    _voice_holdings = [h for h in _voice_holdings if h["symbol"] != sym]
    if len(_voice_holdings) == before:
        raise HTTPException(status_code=404, detail=f"{sym} not found in portfolio")
    return {"action": "removed", "symbol": sym, "portfolio": _portfolio_summary()}


@router.post("/voice/reset")
def voice_reset_portfolio():
    """Reset demo portfolio to default holdings."""
    global _voice_holdings
    _voice_holdings = _copy.deepcopy(_DEFAULT_HOLDINGS)
    return {"action": "reset", "portfolio": _portfolio_summary()}


def _resolve_order_price_and_meta(sym: str, explicit_price: Optional[float], existing: Optional[dict]) -> tuple[float, str, str]:
    """Resolve execution price, company name, and sector for a voice trade order."""
    name = existing["name"] if existing else sym
    sector = existing["sector"] if existing else "Other"

    try:
        from app.core.seed import NSE_SYMBOLS
        for s_sym, s_name, s_sector, s_price, *_ in NSE_SYMBOLS:
            if s_sym == sym:
                if not existing:
                    name = s_name
                    sector = s_sector
                if explicit_price and explicit_price > 0:
                    return round(float(explicit_price), 2), name, sector
                if existing and existing.get("market_price", 0) > 0:
                    return round(float(existing["market_price"]), 2), name, sector
                return round(float(s_price), 2), name, sector
    except Exception:
        pass

    if explicit_price and explicit_price > 0:
        return round(float(explicit_price), 2), name, sector

    if existing and existing.get("market_price", 0) > 0:
        return round(float(existing["market_price"]), 2), name, sector

    try:
        from app import providers
        snap = providers.market_snapshot(sym)
        if snap.get("available") and snap.get("price"):
            return round(float(snap["price"]), 2), name, sector
    except Exception:
        pass

    raise HTTPException(status_code=400, detail=f"Unable to determine market price for {sym}.")


@router.post("/voice/order")
def voice_place_order(req: VoiceOrderRequest, user: Optional[User] = Depends(get_optional_current_user)):
    """Execute a BUY or SELL order from the AI assistant and update the portfolio."""
    global _voice_holdings
    sym = req.symbol.strip().upper()
    side = req.side.strip().upper()
    if side not in {"BUY", "SELL"}:
        raise HTTPException(status_code=400, detail="Order side must be BUY or SELL.")
    if req.quantity < 1:
        raise HTTPException(status_code=400, detail="Order quantity must be at least 1.")
    if req.hands_free and (not user or not req.hands_free_confirmation or not hands_free_authorized(user.id)):
        raise HTTPException(status_code=403, detail="Hands-free authorization is required. Unlock hands-free mode with your password first.")

    existing = _get_holding(sym)
    exec_price, name, sector = _resolve_order_price_and_meta(sym, req.price, existing)

    if side == "BUY":
        if existing:
            old_units = existing["units"]
            old_avg = existing["avg_price"]
            merged_units = old_units + req.quantity
            merged_avg = ((old_units * old_avg) + (req.quantity * exec_price)) / merged_units
            existing["units"] = merged_units
            existing["avg_price"] = round(merged_avg, 2)
            existing["market_price"] = exec_price
            holding = existing
        else:
            holding = {
                "symbol": sym,
                "name": name,
                "sector": sector,
                "units": req.quantity,
                "avg_price": exec_price,
                "market_price": exec_price,
            }
            _voice_holdings.append(holding)
    else:
        if not existing or existing["units"] < req.quantity:
            avail = existing["units"] if existing else 0
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient holdings for {sym}. Available: {avail}, Requested: {req.quantity}.",
            )
        remaining = existing["units"] - req.quantity
        if remaining == 0:
            _voice_holdings = [h for h in _voice_holdings if h["symbol"] != sym]
            holding = {
                "symbol": sym,
                "name": existing["name"],
                "sector": existing["sector"],
                "units": 0,
                "avg_price": existing["avg_price"],
                "market_price": exec_price,
            }
        else:
            existing["units"] = remaining
            existing["market_price"] = exec_price
            holding = existing

    inv = holding["units"] * holding["avg_price"]
    cur = holding["units"] * holding["market_price"]
    h_pnl = round(cur - inv, 2)
    h_pnl_pct = round((h_pnl / inv * 100), 2) if inv else 0.0
    holding_summary = {**holding, "pnl": h_pnl, "pnl_pct": h_pnl_pct}

    return {
        "status": "filled",
        "side": side,
        "symbol": sym,
        "quantity": req.quantity,
        "order_type": (req.order_type or "MARKET").upper(),
        "execution_price": exec_price,
        "holding": holding_summary,
        "portfolio": _portfolio_summary(),
    }
