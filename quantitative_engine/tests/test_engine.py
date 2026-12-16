import numpy as np
import pandas as pd
import pytest

import main


def make_ohlcv(rows: int = 80) -> pd.DataFrame:
    index = pd.date_range("2024-01-01", periods=rows, freq="D")
    close = np.linspace(100.0, 140.0, rows)
    return pd.DataFrame(
        {
            "close": close,
            "high": close + 2.0,
            "low": close - 2.0,
            "volume": np.full(rows, 1_000_000.0),
        },
        index=index,
    )


def make_window(macd_values, signal_values) -> pd.DataFrame:
    return pd.DataFrame({"macd": macd_values, "macd_signal": signal_values})


class TestComputeIndicators:
    def test_adds_indicator_columns_with_valid_history(self):
        df = main.compute_indicators(make_ohlcv())
        for column in ("rsi", "macd", "macd_signal", "bb_upper", "bb_lower", "atr"):
            assert column in df.columns
        latest = df.iloc[-1]
        assert not pd.isna(latest["rsi"])
        assert not pd.isna(latest["macd"])
        assert not pd.isna(latest["macd_signal"])
        assert not pd.isna(latest["bb_upper"])
        assert not pd.isna(latest["bb_lower"])
        assert not pd.isna(latest["atr"])

    def test_short_history_returns_nan_indicators_without_raising(self):
        df = main.compute_indicators(make_ohlcv(rows=20))
        latest = df.iloc[-1]
        for column in ("rsi", "macd", "macd_signal", "bb_upper", "bb_lower", "atr"):
            assert column in df.columns
        assert not pd.isna(latest["rsi"])
        assert pd.isna(latest["macd"])
        assert pd.isna(latest["macd_signal"])
        assert not pd.isna(latest["bb_upper"])
        assert not pd.isna(latest["atr"])


class TestComputeMacdStatus:
    def test_bullish_when_at_least_two_of_three_bars_are_bullish(self):
        recent = make_window([2.0, 2.0, 1.0], [1.0, 1.5, 1.5])
        assert main.compute_macd_status(recent) == "BULLISH"

    def test_bearish_when_at_least_two_of_three_bars_are_bearish(self):
        recent = make_window([1.0, 1.0, 2.0], [1.5, 1.5, 1.0])
        assert main.compute_macd_status(recent) == "BEARISH"

    def test_neutral_on_mixed_signals(self):
        recent = make_window([2.0, 1.0, 1.0], [1.0, 2.0, 1.0])
        assert main.compute_macd_status(recent) == "NEUTRAL"

    def test_neutral_with_nan_values(self):
        recent = make_window([np.nan, np.nan, np.nan], [1.0, 1.0, 1.0])
        assert main.compute_macd_status(recent) == "NEUTRAL"


class TestComputeBollingerZone:
    def test_overbought_at_or_above_upper_band(self):
        assert main.compute_bollinger_zone(110.0, 110.0, 90.0) == "OVERBOUGHT"
        assert main.compute_bollinger_zone(115.0, 110.0, 90.0) == "OVERBOUGHT"

    def test_oversold_at_or_below_lower_band(self):
        assert main.compute_bollinger_zone(90.0, 110.0, 90.0) == "OVERSOLD"
        assert main.compute_bollinger_zone(85.0, 110.0, 90.0) == "OVERSOLD"

    def test_neutral_between_bands(self):
        assert main.compute_bollinger_zone(100.0, 110.0, 90.0) == "NEUTRAL"

    def test_nan_bands_are_ignored(self):
        assert main.compute_bollinger_zone(100.0, np.nan, 90.0) == "NEUTRAL"
        assert main.compute_bollinger_zone(100.0, 90.0, np.nan) == "OVERBOUGHT"
        assert main.compute_bollinger_zone(100.0, np.nan, np.nan) == "NEUTRAL"


class TestComputeVolumeSignal:
    def test_missing_volume_column_is_unavailable(self):
        df = make_ohlcv(rows=25).drop(columns=["volume"])
        assert main.compute_volume_signal(df) == {
            "signal": "UNAVAILABLE",
            "latest": 0,
            "avg_20d": 0,
        }

    def test_all_nan_volume_is_unavailable(self):
        df = make_ohlcv(rows=25)
        df["volume"] = np.nan
        assert main.compute_volume_signal(df)["signal"] == "UNAVAILABLE"

    def test_volume_spike_is_high_conviction(self):
        df = make_ohlcv(rows=25)
        df.loc[df.index[-24:-1], "volume"] = 1_000_000.0
        df.loc[df.index[-1], "volume"] = 2_000_000.0
        result = main.compute_volume_signal(df)
        assert result["signal"] == "HIGH_CONVICTION"
        assert result["latest"] == 2_000_000
        assert result["avg_20d"] == 1_050_000

    def test_normal_volume_is_low_conviction(self):
        df = make_ohlcv(rows=25)
        df["volume"] = 1_000_000.0
        result = main.compute_volume_signal(df)
        assert result["signal"] == "LOW_CONVICTION"
        assert result["latest"] == 1_000_000
        assert result["avg_20d"] == 1_000_000

    def test_nan_latest_volume_degrades_to_zero(self):
        df = make_ohlcv(rows=25)
        df.loc[df.index[-1], "volume"] = np.nan
        result = main.compute_volume_signal(df)
        assert result["signal"] == "LOW_CONVICTION"
        assert result["latest"] == 0


def macro(dxy_regime="STRONG_DOLLAR", liquidity_regime="RESTRICTIVE_LIQUIDITY", volatility_regime="RISK_OFF"):
    return {
        "dxy_regime": dxy_regime,
        "liquidity_regime": liquidity_regime,
        "volatility_regime": volatility_regime,
    }


class TestCalculateCompositeScore:
    def test_extreme_bullish_score_is_clamped_to_95(self):
        score = main.calculate_composite_score(
            rsi=20.0,
            macd_signal="BULLISH",
            bb_position="OVERSOLD",
            macro=macro(
                dxy_regime="WEAK_DOLLAR",
                liquidity_regime="EXPANSIVE_ACCOMMODATION",
                volatility_regime="RISK_ON",
            ),
            lexicon_score=1.0,
            options_data={"options_regime": "BEARISH_HEDGING"},
        )
        assert score == 95

    def test_extreme_bearish_score_remains_within_floor(self):
        score = main.calculate_composite_score(
            rsi=80.0,
            macd_signal="BEARISH",
            bb_position="OVERBOUGHT",
            macro=macro(),
            lexicon_score=-1.0,
            options_data={"options_regime": "BULLISH_COMPLACENCY"},
        )
        assert score == 5
        assert 1 <= score <= 95

    def test_lexicon_score_is_clamped_before_weighting(self):
        high = main.calculate_composite_score(
            50.0, "NEUTRAL", "NEUTRAL", macro(), 5.0, {"options_regime": "NEUTRAL"}
        )
        capped = main.calculate_composite_score(
            50.0, "NEUTRAL", "NEUTRAL", macro(), 1.0, {"options_regime": "NEUTRAL"}
        )
        low = main.calculate_composite_score(
            50.0, "NEUTRAL", "NEUTRAL", macro(), -5.0, {"options_regime": "NEUTRAL"}
        )
        floor = main.calculate_composite_score(
            50.0, "NEUTRAL", "NEUTRAL", macro(), -1.0, {"options_regime": "NEUTRAL"}
        )
        assert high == capped
        assert low == floor

    @pytest.mark.parametrize("rsi", [0.0, 30.0, 50.0, 70.0, 100.0])
    @pytest.mark.parametrize("macd_signal", ["BULLISH", "NEUTRAL", "BEARISH"])
    @pytest.mark.parametrize("bb_position", ["OVERSOLD", "NEUTRAL", "OVERBOUGHT"])
    def test_score_is_always_in_integer_bounds(self, rsi, macd_signal, bb_position):
        score = main.calculate_composite_score(
            rsi,
            macd_signal,
            bb_position,
            macro(),
            -0.25,
            {"options_regime": "NEUTRAL"},
        )
        assert isinstance(score, int)
        assert 1 <= score <= 95
