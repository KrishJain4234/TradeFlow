import math
from typing import Any


def calculate_screener_metrics(history: Any) -> dict[str, Any]:
    metrics: dict[str, Any] = {
        "return_1m": None,
        "return_1d": None,
        "return_52w": None,
        "volume_1d": None,
        "volume_1w_diff": None,
        "price_history": [],
        "rsi_14": None,
        "macd_histogram": None,
    }
    if "Close" not in history:
        return metrics

    closes = history["Close"].dropna()
    if closes.empty:
        return metrics

    metrics["price_history"] = [round(float(value), 2) for value in closes.tail(20)]
    if len(closes) >= 2:
        previous = float(closes.iloc[-2])
        latest = float(closes.iloc[-1])
        if previous:
            metrics["return_1d"] = round((latest - previous) / previous * 100, 2)
        first = float(closes.iloc[0])
        duration = closes.index[-1] - closes.index[0]
        if first and getattr(duration, "days", 0) >= 350:
            metrics["return_52w"] = round((latest - first) / first * 100, 2)
    if len(closes) >= 20:
        first_month_close = float(closes.iloc[-20])
        if first_month_close:
            metrics["return_1m"] = round((float(closes.iloc[-1]) - first_month_close) / first_month_close * 100, 2)

    if "Volume" in history:
        volumes = history["Volume"].dropna()
        if not volumes.empty:
            metrics["volume_1d"] = int(volumes.iloc[-1])
        if len(volumes) >= 6:
            average_week_volume = float(volumes.iloc[-6:-1].mean())
            if average_week_volume:
                metrics["volume_1w_diff"] = round((float(volumes.iloc[-1]) - average_week_volume) / average_week_volume * 100, 2)

    if len(closes) >= 15:
        changes = closes.diff().dropna()
        gains = changes.clip(lower=0).rolling(window=14).mean().iloc[-1]
        losses = (-changes.clip(upper=0)).rolling(window=14).mean().iloc[-1]
        if math.isfinite(float(gains)) and math.isfinite(float(losses)):
            if losses == 0:
                rsi = 100.0 if gains > 0 else 50.0
            elif gains == 0:
                rsi = 0.0
            else:
                rsi = 100 - 100 / (1 + gains / losses)
            metrics["rsi_14"] = round(float(rsi), 2)

    if len(closes) >= 35:
        macd_line = closes.ewm(span=12, adjust=False).mean() - closes.ewm(span=26, adjust=False).mean()
        signal_line = macd_line.ewm(span=9, adjust=False).mean()
        metrics["macd_histogram"] = round(float(macd_line.iloc[-1] - signal_line.iloc[-1]), 4)

    return metrics
