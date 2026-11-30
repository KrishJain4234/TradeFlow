"""Offline demo of TradeFlow's restricted Python strategy interpreter.

Run from the repository root with: python scripts/demo_algorithm.py
This uses deterministic sample prices and does not contact the API or a broker.
"""

from decimal import Decimal
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.rules.strategy_runtime import evaluate_strategy, validate_strategy


def run_demo(title: str, source: str, prices: list[str]) -> None:
    spec = validate_strategy(source)
    symbol = spec["symbol"]
    side = spec["side"]
    quantity = spec["quantity"]
    cash = Decimal("100000.00")
    entry_price: Decimal | None = None
    position = 0

    print(f"\n{title}")
    print("=" * len(title))
    print(source)
    print(f"Starting paper cash: INR {cash:,.2f}\n")

    for raw_price in prices:
        price = Decimal(raw_price)
        action = evaluate_strategy(source, symbol, price)
        if position == 0 and action:
            entry_price = price
            position = quantity if side == "BUY" else -quantity
            cash += -price * quantity if side == "BUY" else price * quantity
            print(f"INR {price:,.2f}  TRIGGER -> simulated {side} {quantity} {symbol}")
            continue

        if position == 0 or entry_price is None:
            print(f"INR {price:,.2f}  waiting for entry trigger")
            continue

        stop = spec["stop_loss_price"]
        target = spec["take_profit_price"]
        if side == "BUY":
            reason = "stop loss" if stop is not None and price <= stop else "take profit" if target is not None and price >= target else None
        else:
            reason = "stop loss" if stop is not None and price >= stop else "take profit" if target is not None and price <= target else None
        if reason:
            exit_side = "SELL" if side == "BUY" else "BUY"
            cash += price * quantity if exit_side == "SELL" else -price * quantity
            print(f"INR {price:,.2f}  {reason.upper()} -> simulated {exit_side} {quantity} {symbol}")
            position = 0
            entry_price = None
        else:
            print(f"INR {price:,.2f}  holding {abs(position)} {symbol}")

    if position:
        unrealized = (Decimal(prices[-1]) - entry_price) * position
        print(f"Position still open; unrealized P&L: INR {unrealized:,.2f}")
    else:
        print(f"Position closed; cash after simulated fills: INR {cash:,.2f}")


if __name__ == "__main__":
    run_demo(
        "Long trade: take profit", 
        'if price("RELIANCE") >= 3000:\n    place_order("BUY", quantity=2, stop_loss=2850, take_profit=3300)',
        ["2900", "3025", "3200", "3310"],
    )
    run_demo(
        "Short trade: stop loss", 
        'if price("TCS") <= 500:\n    place_order("SELL", quantity=1, stop_loss=550, take_profit=450)',
        ["510", "490", "465", "560"],
    )
