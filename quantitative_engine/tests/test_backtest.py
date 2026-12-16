
import numpy as np
import pandas as pd
import pytest

import backtest


def make_prices(rows: int = 180) -> pd.DataFrame:
    index = pd.date_range("2020-01-01", periods=rows, freq="B")
    steps = np.arange(rows)
    close = 100.0 + 12.0 * np.sin(steps / 7.0) + 0.08 * steps
    open_ = np.roll(close, 1)
    open_[0] = close[0]
    return pd.DataFrame(
        {
            "open": open_,
            "high": np.maximum(open_, close) + 1.0,
            "low": np.minimum(open_, close) - 1.0,
            "close": close,
            "volume": np.full(rows, 1_000_000.0),
        },
        index=index,
    )


class TestTechnicalScore:
    def test_scores_are_bounded_after_warmup(self):
        df = make_prices()
        scores = backtest.compute_technical_scores(df)

        assert scores.iloc[:30].isna().all()
        valid = scores.dropna()
        assert len(valid) > 50
        assert valid.min() >= 1
        assert valid.max() <= 95

    def test_future_prices_do_not_change_past_scores(self):
        df = make_prices()
        cutoff = 120
        baseline = backtest.compute_technical_scores(df)

        changed = df.copy()
        changed.iloc[cutoff:, changed.columns.get_loc("close")] *= 3.0
        changed.iloc[cutoff:, changed.columns.get_loc("high")] *= 3.0
        changed.iloc[cutoff:, changed.columns.get_loc("open")] *= 3.0
        changed.iloc[cutoff:, changed.columns.get_loc("low")] *= 3.0
        altered = backtest.compute_technical_scores(changed)

        pd.testing.assert_series_equal(
            baseline.iloc[:cutoff], altered.iloc[:cutoff], check_names=False
        )


class TestBacktestNoLookAhead:
    def test_equity_curve_does_not_change_when_future_prices_change(self):
        df = make_prices()
        cutoff = 120
        cutoff_date = df.index[cutoff].strftime("%Y-%m-%d")

        baseline = backtest.run_backtest_on_frame(df, upper_threshold=55.0, cost_bps=10.0)
        changed = df.copy()
        for column in ("open", "high", "low", "close"):
            changed.iloc[cutoff + 1:, changed.columns.get_loc(column)] *= 2.5
        altered = backtest.run_backtest_on_frame(changed, upper_threshold=55.0, cost_bps=10.0)

        baseline_prefix = [
            point for point in baseline["equity_curve"] if point["date"] <= cutoff_date
        ]
        altered_prefix = [
            point for point in altered["equity_curve"] if point["date"] <= cutoff_date
        ]
        assert baseline_prefix == altered_prefix

    def test_signal_executes_at_next_bar_open(self):
        df = make_prices()
        threshold = 40.0
        scores = backtest.compute_technical_scores(df)
        signal_dates = [
            date for date in df.index if not pd.isna(scores.loc[date]) and scores.loc[date] > threshold
        ]
        signal_date = signal_dates[0]

        result = backtest.run_backtest_on_frame(df, upper_threshold=threshold, cost_bps=0.0)
        first_trade = result["trades"][0]

        expected_position = list(df.index).index(signal_date) + 1
        expected_entry_date = df.index[expected_position].strftime("%Y-%m-%d")
        assert first_trade["entry_date"] == expected_entry_date
        assert first_trade["entry_price"] == pytest.approx(
            round(float(df["open"].iloc[expected_position]), 4)
        )


class TestBacktestMetrics:
    def test_returns_all_required_metrics(self):
        result = backtest.run_backtest_on_frame(make_prices(), upper_threshold=55.0)
        required = {
            "total_return",
            "cagr",
            "sharpe",
            "max_drawdown",
            "win_rate",
            "number_of_trades",
            "final_equity",
        }

        assert required.issubset(result["metrics"]["strategy"].keys())
        assert required.issubset(result["metrics"]["buy_and_hold"].keys())
        assert result["metrics"]["strategy"]["max_drawdown"] <= 0
        assert result["metrics"]["buy_and_hold"]["max_drawdown"] <= 0
        assert 0.0 <= result["metrics"]["strategy"]["win_rate"] <= 1.0
        assert isinstance(result["metrics"]["strategy"]["number_of_trades"], int)
        assert result["disclaimer"]

    def test_transaction_costs_reduce_returns(self):
        df = make_prices()
        free = backtest.run_backtest_on_frame(df, upper_threshold=40.0, cost_bps=0.0)
        costly = backtest.run_backtest_on_frame(df, upper_threshold=40.0, cost_bps=50.0)

        assert costly["metrics"]["strategy"]["final_equity"] < free["metrics"]["strategy"]["final_equity"]

    def test_threshold_is_configurable(self):
        df = make_prices()
        never = backtest.run_backtest_on_frame(df, upper_threshold=95.0, cost_bps=10.0)
        active = backtest.run_backtest_on_frame(df, upper_threshold=40.0, cost_bps=10.0)

        assert never["metrics"]["strategy"]["number_of_trades"] == 0
        assert never["metrics"]["strategy"]["total_return"] == 0
        assert active["metrics"]["strategy"]["number_of_trades"] > 0

    def test_short_history_raises(self):
        df = make_prices(rows=25)
        with pytest.raises(ValueError):
            backtest.run_backtest_on_frame(df)

    def test_negative_cost_raises(self):
        with pytest.raises(ValueError):
            backtest.run_backtest_on_frame(make_prices(), cost_bps=-1)


class TestRunBacktestWrapper:
    def test_fetches_data_and_returns_requested_range(self, monkeypatch):
        df = make_prices(rows=260)
        calls = {}

        class FakeTicker:
            def __init__(self, symbol):
                calls["symbol"] = symbol

            def history(self, start=None, end=None, auto_adjust=True):
                calls["start"] = start
                calls["end"] = end
                calls["auto_adjust"] = auto_adjust
                return df

        monkeypatch.setattr(backtest.yf, "Ticker", FakeTicker)

        result = backtest.run_backtest(
            "spy",
            start_date="2020-02-01",
            end_date="2020-09-01",
            upper_threshold=50.0,
            cost_bps=10.0,
        )

        assert calls["symbol"] == "SPY"
        assert calls["auto_adjust"] is True
        assert calls["start"] < "2020-02-01"
        assert calls["end"] > "2020-09-01"
        assert result["ticker"] == "SPY"
        assert result["start_date"] == "2020-02-01"
        assert result["end_date"] == "2020-09-01"
        assert result["bars"] > 50

