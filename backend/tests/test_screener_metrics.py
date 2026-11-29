import sys
import unittest
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.market.indicators import calculate_screener_metrics


class ScreenerMetricsTests(unittest.TestCase):
    def test_calculates_intraday_metrics_and_chart_history(self):
        index = pd.date_range(end="2026-11-27", periods=370, freq="D")
        closes = [100 + value + value * value / 100 for value in range(len(index))]
        volumes = [1000] * (len(index) - 1) + [1500]
        history = pd.DataFrame({"Close": closes, "Volume": volumes}, index=index)

        metrics = calculate_screener_metrics(history)

        expected_1d = round((closes[-1] - closes[-2]) / closes[-2] * 100, 2)
        expected_52w = round((closes[-1] - closes[0]) / closes[0] * 100, 2)
        self.assertEqual(metrics["return_1d"], expected_1d)
        self.assertEqual(metrics["volume_1d"], 1500)
        self.assertEqual(metrics["volume_1w_diff"], 50.0)
        self.assertEqual(metrics["return_52w"], expected_52w)
        self.assertEqual(len(metrics["price_history"]), 20)
        self.assertEqual(metrics["rsi_14"], 100.0)
        self.assertGreater(metrics["macd_histogram"], 0)

    def test_omits_52_week_return_when_history_is_short(self):
        index = pd.date_range(end="2026-11-27", periods=30, freq="D")
        history = pd.DataFrame({"Close": range(100, 130), "Volume": range(1000, 1030)}, index=index)

        metrics = calculate_screener_metrics(history)

        self.assertIsNone(metrics["return_52w"])
        self.assertIsNotNone(metrics["return_1d"])


if __name__ == "__main__":
    unittest.main()
