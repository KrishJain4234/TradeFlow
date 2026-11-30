"""
Market cache tests — no HTTP client needed.

We test the cache service functions (seed_market_caches, upsert_*, get_cached_*)
and the router handler functions directly (by calling them with a real SQLAlchemy
session) to avoid TestClient / httpx which requires network sockets.
"""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

# Must be set before any app imports so config reads them
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["ENABLE_YFINANCE"] = "false"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.db import Base
from app.core.seed import seed_database
from app.market.cache import (
    get_cached_live_quotes,
    get_cached_screener_stocks,
    seed_market_caches,
    upsert_live_quotes,
    upsert_screener_rows,
)
import app.market.router as market_router_module


class MarketCacheServiceTests(unittest.TestCase):
    """Test the cache service layer: seed, upsert, get functions."""

    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        db = self.Session()
        try:
            seed_database(db)
            seed_market_caches(db)
        finally:
            db.close()

    def tearDown(self):
        Base.metadata.drop_all(bind=self.engine)

    def test_seed_market_caches_populates_screener_rows(self):
        db = self.Session()
        try:
            rows, _, _ = get_cached_screener_stocks(db)
            self.assertGreater(len(rows), 0, "Expected at least one screener row after seeding")
            symbols = {r["symbol"] for r in rows}
            self.assertIn("RELIANCE", symbols)
        finally:
            db.close()

    def test_seed_market_caches_populates_live_quotes(self):
        db = self.Session()
        try:
            quotes, _, _ = get_cached_live_quotes(db, None)
            self.assertGreater(len(quotes), 0, "Expected at least one live quote after seeding")
        finally:
            db.close()

    def test_upsert_screener_rows_updates_close_price(self):
        db = self.Session()
        try:
            upsert_screener_rows(
                db,
                [
                    {
                        "symbol": "RELIANCE",
                        "name": "Reliance Industries Ltd",
                        "sub_sector": "Oil & Gas Refining & Marketing",
                        "sector": "Energy",
                        "market_cap_cr": 1999999.0,
                        "close_price": 2999.5,
                        "pe_ratio": 25.0,
                        "roe": 19.0,
                        "pb_ratio": 2.5,
                        "return_1m": 5.0,
                        "return_1d": 1.5,
                        "return_52w": 20.0,
                        "volume_1d": 1000000,
                        "volume_1w_diff": 12.0,
                        "price_history": [2900.0, 2999.5],
                        "rsi_14": 60.0,
                        "macd_histogram": 1.2,
                    }
                ],
                is_live=True,
            )
            rows, _, is_stale = get_cached_screener_stocks(db)
            # With is_live=True data, stale should be False
            self.assertFalse(is_stale)
            rel = next(r for r in rows if r["symbol"] == "RELIANCE")
            self.assertEqual(rel["close_price"], 2999.5)
        finally:
            db.close()

    def test_upsert_live_quotes_updates_price(self):
        db = self.Session()
        try:
            upsert_live_quotes(
                db,
                [
                    {
                        "available": True,
                        "symbol": "TCS",
                        "provider_symbol": "TCS.NS",
                        "price": 4125.75,
                        "previous_close": 4100.0,
                        "change": 25.75,
                        "change_percent": 0.63,
                        "currency": "INR",
                        "data_timestamp": "2026-11-30T12:00:00+00:00",
                    }
                ],
                is_live=True,
            )
            quotes, _, _ = get_cached_live_quotes(db, ["TCS"])
            self.assertEqual(len(quotes), 1)
            self.assertEqual(quotes[0]["price"], 4125.75)
        finally:
            db.close()

    def test_seed_is_idempotent(self):
        """Calling seed_market_caches twice must not raise or duplicate rows."""
        db = self.Session()
        try:
            seed_market_caches(db)  # second call
            rows, _, _ = get_cached_screener_stocks(db)
            symbols = [r["symbol"] for r in rows]
            self.assertEqual(len(symbols), len(set(symbols)), "Duplicate symbols after double seed")
        finally:
            db.close()


class MarketRouterHandlerTests(unittest.TestCase):
    """Test router handler functions directly (no HTTP)."""

    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        db = self.Session()
        try:
            seed_database(db)
            seed_market_caches(db)
        finally:
            db.close()

    def tearDown(self):
        Base.metadata.drop_all(bind=self.engine)

    def test_screener_handler_returns_cache_hit_and_triggers_refresh_on_stale(self):
        db = self.Session()
        try:
            with patch.object(market_router_module, "trigger_screener_refresh", return_value=True) as mock_trigger:
                result = market_router_module.screener_stocks(
                    sector=None,
                    market_cap_min=None,
                    market_cap_max=None,
                    pe_max=None,
                    sort_by="market_cap_cr",
                    sort_dir="desc",
                    page=1,
                    per_page=10,
                    refresh=False,
                    db=db,
                )
            self.assertTrue(result["cache_hit"])
            self.assertGreater(result["total"], 0)
            mock_trigger.assert_called_once()
        finally:
            db.close()

    def test_screener_handler_does_not_trigger_refresh_after_live_upsert(self):
        # First upsert live data to make cache fresh
        db = self.Session()
        try:
            upsert_screener_rows(
                db,
                [
                    {
                        "symbol": "RELIANCE",
                        "name": "Reliance Industries Ltd",
                        "sub_sector": "Oil & Gas",
                        "sector": "Energy",
                        "market_cap_cr": 1999999.0,
                        "close_price": 2999.5,
                        "pe_ratio": 25.0,
                        "roe": 19.0,
                        "pb_ratio": 2.5,
                        "return_1m": 5.0,
                        "return_1d": 1.5,
                        "return_52w": 20.0,
                        "volume_1d": 1000000,
                        "volume_1w_diff": 12.0,
                        "price_history": [2900.0, 2999.5],
                        "rsi_14": 60.0,
                        "macd_histogram": 1.2,
                    }
                ],
                is_live=True,
            )
            with patch.object(market_router_module, "trigger_screener_refresh") as mock_trigger:
                result = market_router_module.screener_stocks(
                    sector=None,
                    market_cap_min=None,
                    market_cap_max=None,
                    pe_max=None,
                    sort_by="market_cap_cr",
                    sort_dir="desc",
                    page=1,
                    per_page=10,
                    refresh=False,
                    db=db,
                )
            mock_trigger.assert_not_called()
            rel = next(r for r in result["results"] if r["symbol"] == "RELIANCE")
            self.assertEqual(rel["close_price"], 2999.5)
        finally:
            db.close()

    def test_live_market_handler_returns_cache_hit_and_triggers_refresh(self):
        db = self.Session()
        try:
            with patch.object(market_router_module, "trigger_live_quotes_refresh", return_value=True) as mock_trigger:
                result = market_router_module.read_live_market(
                    symbols=None,
                    refresh=False,
                    db=db,
                )
            self.assertTrue(result["cache_hit"])
            self.assertGreater(len(result["quotes"]), 0)
            mock_trigger.assert_called_once()
        finally:
            db.close()

    def test_live_market_handler_returns_updated_price_after_upsert(self):
        db = self.Session()
        try:
            upsert_live_quotes(
                db,
                [
                    {
                        "available": True,
                        "symbol": "TCS",
                        "provider_symbol": "TCS.NS",
                        "price": 4125.75,
                        "previous_close": 4100.0,
                        "change": 25.75,
                        "change_percent": 0.63,
                        "currency": "INR",
                        "data_timestamp": "2026-11-30T12:00:00+00:00",
                    }
                ],
                is_live=True,
            )
            with patch.object(market_router_module, "trigger_live_quotes_refresh") as mock_trigger:
                result = market_router_module.read_live_market(
                    symbols="TCS",
                    refresh=False,
                    db=db,
                )
            mock_trigger.assert_not_called()
            self.assertEqual(result["quotes"][0]["price"], 4125.75)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
