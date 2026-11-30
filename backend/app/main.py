import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import Base, engine, SessionLocal, ensure_algorithm_strategy_code_column, get_db
from app.core.seed import seed_database
from app.core.models import User
from app.auth.deps import get_current_user
from app.auth.router import router as auth_router
from app.market.router import router as market_router
from app.market.cache import (
    get_cached_live_quotes,
    get_cached_screener_stocks,
    trigger_live_quotes_refresh,
    trigger_screener_refresh,
)
from app.market.service import get_indices, get_user_watchlist
from app.portfolio.router import router as portfolio_router
from app.portfolio.service import get_user_portfolio
from app.orders.router import router as orders_router
from app.orders.service import list_user_orders
from app.rules.router import router as rules_router
from app.rules.service import evaluate_rules_and_expiry
from app.rules.algorithms import evaluate_algorithms
from app.broker.router import router as broker_router
from app.audit.router import router as audit_router
from app.notifications.router import router as notifications_router
from app.ai_voice import (
    AssistantRequest,
    ExplainRequest,
    SpeechRequest,
    TranscriptionRequest,
    assistant,
    explain,
    normalize_numbers,
    providers as voice_providers,
    resolve_symbol,
    router as ai_voice_router,
)

logger = logging.getLogger("tradeflow")


async def _background_worker():
    while True:
        try:
            await asyncio.sleep(settings.RULE_EVAL_INTERVAL_SECONDS)
            db = SessionLocal()
            try:
                evaluate_rules_and_expiry(db)
                evaluate_algorithms(db)
                _, _, quotes_stale = get_cached_live_quotes(db)
                _, _, screener_stale = get_cached_screener_stocks(db)
                if quotes_stale:
                    trigger_live_quotes_refresh()
                if screener_stale:
                    trigger_screener_refresh()
            finally:
                db.close()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.exception("Background rule evaluator error: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_algorithm_strategy_code_column(engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    trigger_live_quotes_refresh()
    trigger_screener_refresh()

    task = asyncio.create_task(_background_worker())
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(
    title="TradeFlow API",
    version="1.0.0",
    description="Voice-first financial access platform backend",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(market_router)
app.include_router(portfolio_router)
app.include_router(orders_router)
app.include_router(rules_router)
app.include_router(broker_router)
app.include_router(audit_router)
app.include_router(notifications_router)
app.include_router(ai_voice_router)


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health():
    voice_status = voice_providers.provider_status()
    return {
        "status": "ok",
        "yfinance_enabled": settings.ENABLE_YFINANCE,
        "pollinations_configured": bool(voice_status["pollinations"]),
        "anthropic_configured": bool(voice_status["anthropic"]),
        "sarvam_configured": bool(settings.SARVAM_API_KEY),
        "nivesh_configured": bool(voice_status["nivesh"]),
        "mode": "integrated" if (voice_status["anthropic"] or voice_status["pollinations"]) else "unavailable",
        "languages": {"en": "English", "hi": "Hindi", "kn": "Kannada", "mr": "Marathi", "gu": "Gujarati", "ta": "Tamil"},
        "voice": voice_status,
    }


@app.get("/api/dashboard")
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {
        "indices": get_indices(),
        "watchlist": get_user_watchlist(db, user.id),
        "portfolio": get_user_portfolio(db, user.id),
        "recent_orders": list_user_orders(db, user.id)[:5],
    }


DIST_DIR = Path(__file__).resolve().parents[2] / "dist"
if (DIST_DIR / "index.html").is_file():
    if (DIST_DIR / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")

    _dist_resolved = DIST_DIR.resolve()

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        if full_path:
            candidate = (_dist_resolved / full_path).resolve()
            if candidate.is_relative_to(_dist_resolved) and candidate.is_file():
                return FileResponse(candidate)
        return FileResponse(_dist_resolved / "index.html")


