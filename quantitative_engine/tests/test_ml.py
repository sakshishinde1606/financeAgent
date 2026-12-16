import asyncio
from types import SimpleNamespace
import json
import math
import warnings

import numpy as np
import pandas as pd
import pytest

import main
import train_lightgbm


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


class FakeClassifier:
    def __init__(self, prob: float = 0.61):
        self.prob = prob
        self.last_frame = None

    def predict_proba(self, frame):
        self.last_frame = frame
        return np.array([[1.0 - self.prob, self.prob]])


class FakeExplainer:
    def __init__(self, values):
        self.values = np.asarray(values, dtype=float)

    def shap_values(self, frame):
        return self.values


class TestComputeProbUp:
    def test_returns_none_without_model(self, monkeypatch):
        monkeypatch.setattr(main, "lgbm_model", None)
        result = main.compute_prob_up(50.0, 0.1, 0.5, 0.02, 0.01, 0.01, 1.0)
        assert result is None

    def test_returns_calibrated_probability_with_model(self, monkeypatch):
        fake = FakeClassifier(prob=0.61234)
        monkeypatch.setattr(main, "lgbm_model", fake)
        monkeypatch.setattr(main, "lgbm_features", list(main.DEFAULT_FEATURE_COLS))

        result = main.compute_prob_up(55.0, 0.2, 0.4, 0.03, 0.02, 0.01, 1.2)

        assert result == round(0.61234, 4)
        assert 0.0 <= result <= 1.0
        assert list(fake.last_frame.columns) == list(main.DEFAULT_FEATURE_COLS)
        assert fake.last_frame.iloc[0]["rsi"] == 55.0

    def test_failure_returns_none(self, monkeypatch):
        class Broken:
            def predict_proba(self, frame):
                raise RuntimeError("boom")

        monkeypatch.setattr(main, "lgbm_model", Broken())
        assert main.compute_prob_up(50.0, 0.0, 0.5, 0.0, 0.0, 0.0, 1.0) is None


class TestComputeFeatureImportance:
    def test_uses_shap_values_to_rank_features(self, monkeypatch):
        fake_model = object()
        monkeypatch.setattr(main, "lgbm_model", fake_model)
        monkeypatch.setattr(main, "lgbm_features", list(main.DEFAULT_FEATURE_COLS))
        # Feature order: rsi, macd_diff, bb_position, bb_width, atr_pct, vol_10d, volume_ratio
        shap_values = [0.4, 2.5, 0.1, 1.5, 0.05, 0.9, 0.3]
        monkeypatch.setattr(
            main,
            "_get_shap_explainer",
            lambda: FakeExplainer(np.array([shap_values])),
        )

        ranking = main.compute_feature_importance(
            50.0, 0.0, 0.5, 0.02, 0.01, 0.01, 1.0
        )

        assert ranking == [
            "MACD",
            "BB_WIDTH",
            "VOLATILITY",
            "RSI",
            "VOLUME",
            "BOLLINGER",
            "ATR",
        ]

    def test_falls_back_to_rules_without_model(self, monkeypatch):
        monkeypatch.setattr(main, "lgbm_model", None)
        ranking = main.compute_feature_importance(
            90.0, 0.0, 0.5, 0.0, 0.0, 0.0, 1.0
        )
        assert ranking[0] == "RSI"
        assert set(ranking) == {"RSI", "MACD", "BOLLINGER", "ATR", "VOLUME"}

    def test_handles_list_shap_output_and_suppresses_legacy_warning(self, monkeypatch):
        class ListExplainer:
            def shap_values(self, frame):
                warnings.warn(
                    "LightGBM binary classifier with TreeExplainer shap values output has changed to a list of ndarray",
                    UserWarning,
                )
                class_zero = np.zeros((1, 7))
                class_one = np.array([[0.4, 2.5, 0.1, 1.5, 0.05, 0.9, 0.3]])
                return [class_zero, class_one]

        monkeypatch.setattr(main, "lgbm_model", object())
        monkeypatch.setattr(main, "lgbm_features", list(main.DEFAULT_FEATURE_COLS))
        monkeypatch.setattr(main, "_get_shap_explainer", lambda: ListExplainer())

        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            ranking = main.compute_feature_importance(
                50.0, 0.0, 0.5, 0.02, 0.01, 0.01, 1.0
            )

        assert ranking == [
            "MACD",
            "BB_WIDTH",
            "VOLATILITY",
            "RSI",
            "VOLUME",
            "BOLLINGER",
            "ATR",
        ]
        assert not any("LightGBM binary classifier" in str(w.message) for w in caught)

    def test_handles_3d_shap_ndarray_positive_class(self, monkeypatch):
        class ThreeDExplainer:
            def shap_values(self, frame):
                values = np.zeros((1, 7, 2))
                values[0, :, 1] = [0.4, 2.5, 0.1, 1.5, 0.05, 0.9, 0.3]
                return values

        monkeypatch.setattr(main, "lgbm_model", object())
        monkeypatch.setattr(main, "lgbm_features", list(main.DEFAULT_FEATURE_COLS))
        monkeypatch.setattr(main, "_get_shap_explainer", lambda: ThreeDExplainer())

        ranking = main.compute_feature_importance(
            50.0, 0.0, 0.5, 0.02, 0.01, 0.01, 1.0
        )

        assert ranking[0] == "MACD"
        assert "ATR" in ranking


class TestComputeAnomalyFlag:
    def test_standardizes_features_before_prediction(self, monkeypatch):
        seen = {}

        class FakeScaler:
            def transform(self, values):
                seen["raw"] = values.copy()
                return np.zeros_like(values)

        class FakeDetector:
            def predict(self, values):
                seen["scaled"] = values.copy()
                return np.array([-1])

        def fake_get_feature_importance(*args, **kwargs):
            return []

        monkeypatch.setattr(main, "anomaly_detector", FakeDetector())
        monkeypatch.setattr(main, "anomaly_scaler", FakeScaler())
        monkeypatch.setattr(main, "anomaly_features", ["price_vol_10d", "volume_ratio"])

        assert main.compute_anomaly_flag(make_ohlcv()) is True
        assert seen["raw"].shape == (1, 2)
        assert np.all(seen["scaled"] == 0.0)

    def test_returns_false_when_features_are_nan(self, monkeypatch):
        class FakeDetector:
            def predict(self, values):
                raise AssertionError("should not predict on NaN features")

        monkeypatch.setattr(main, "anomaly_detector", FakeDetector())
        monkeypatch.setattr(main, "anomaly_scaler", None)
        df = make_ohlcv(rows=12)
        df["volume"] = np.nan
        assert main.compute_anomaly_flag(df) is False


class TestModelInfo:
    def test_returns_required_fields(self):
        info = asyncio.run(main.model_info())
        for key in ("training_date", "universe", "cv_metrics", "features"):
            assert key in info
        assert isinstance(info["features"], list)
        assert isinstance(info["universe"], list)


class TestWalkForwardSplits:
    def test_splits_are_time_ordered_with_horizon_gap(self):
        dates = pd.date_range("2024-01-01", periods=60, freq="B")
        rows = []
        for date in dates:
            for ticker in ("AAA", "BBB"):
                rows.append({"date": date, "ticker": ticker, "target": 1})
        df = pd.DataFrame(rows)

        folds = list(train_lightgbm.walk_forward_splits(df, n_splits=3))
        assert len(folds) == 3
        unique_dates = np.sort(df["date"].unique())

        for fold_number, train_df, test_df in folds:
            assert not train_df.empty
            assert not test_df.empty
            train_end = train_df["date"].max()
            test_start = test_df["date"].min()
            assert train_end < test_start

            train_pos = int(np.where(unique_dates == train_end)[0][0])
            test_pos = int(np.where(unique_dates == test_start)[0][0])
            assert test_pos - train_pos >= train_lightgbm.HORIZON_DAYS + 1


class TestAnalyzeResponse:
    def test_analyze_includes_prob_up(self, monkeypatch):
        class FakeTicker:
            def __init__(self, ticker):
                self.ticker = ticker

            def history(self, period="1y"):
                return make_ohlcv(rows=120)

        monkeypatch.setattr(main.yf, "Ticker", FakeTicker)
        monkeypatch.setattr(
            main,
            "get_macro_regime_telemetry",
            lambda: {
                "us_10y_yield": 4.0,
                "vix_close": 15.0,
                "dxy": 100.0,
                "liquidity_regime": "EXPANSIVE_ACCOMMODATION",
                "volatility_regime": "RISK_ON",
                "dxy_regime": "WEAK_DOLLAR",
            },
        )
        monkeypatch.setattr(
            main,
            "get_options_put_call_ratio",
            lambda: {"put_call_ratio": 1.0, "options_regime": "NEUTRAL"},
        )
        monkeypatch.setattr(main, "compute_prob_up", lambda *args: 0.61)
        monkeypatch.setattr(main, "compute_feature_importance", lambda *args: ["RSI"])
        monkeypatch.setattr(main, "compute_anomaly_flag", lambda *args: False)

        response = asyncio.run(
            main.analyze_asset(main.AnalyzeRequest(ticker="TEST", news=""))
        )

        assert response["ml_signals"]["prob_up"] == 0.61
        assert "finbert_sentiment_score" not in response["ml_signals"]
        assert "lstm_sequence_pattern" not in response["ml_signals"]


def _assert_json_finite(value, path="$"):
    if isinstance(value, dict):
        for key, item in value.items():
            _assert_json_finite(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _assert_json_finite(item, f"{path}[{index}]")
    elif isinstance(value, float):
        assert math.isfinite(value), f"Non-finite float at {path}"


class TestAnalyzeEndpointRegression:
    def test_trailing_nan_row_and_zero_volume_returns_200_without_nan(self, monkeypatch):
        from fastapi.testclient import TestClient

        def make_df_with_trailing_nan():
            rows = 120
            index = pd.date_range("2024-01-01", periods=rows, freq="D")
            close = np.linspace(100.0, 140.0, rows)
            df = pd.DataFrame(
                {
                    "Open": close,
                    "High": close + 2.0,
                    "Low": close - 2.0,
                    "Close": close,
                    "Volume": np.zeros(rows),
                },
                index=index,
            )
            df.loc[df.index[-1], ["Open", "High", "Low", "Close", "Volume"]] = np.nan
            return df

        class FakeTicker:
            def __init__(self, ticker):
                self.ticker = ticker

            def history(self, period="1y"):
                return make_df_with_trailing_nan()

        monkeypatch.setattr(main.yf, "Ticker", FakeTicker)
        monkeypatch.setattr(
            main,
            "get_macro_regime_telemetry",
            lambda: {
                "us_10y_yield": 4.25,
                "vix_close": 18.5,
                "dxy": 104.0,
                "liquidity_regime": "RESTRICTIVE_LIQUIDITY",
                "volatility_regime": "RISK_ON",
                "dxy_regime": "STRONG_DOLLAR",
            },
        )
        monkeypatch.setattr(
            main,
            "get_options_put_call_ratio",
            lambda: {"put_call_ratio": 1.0, "options_regime": "NEUTRAL"},
        )

        client = TestClient(main.app)
        response = client.post(
            "/api/v1/analyze", json={"ticker": "NVDA", "news": ""}
        )

        assert response.status_code == 200
        body = response.json()
        json.dumps(body, allow_nan=False)
        _assert_json_finite(body)
        assert body["live_price"] > 0
        assert body["ml_signals"]["prob_up"] is not None


class TestSanitizeForJson:
    def test_converts_nonfinite_and_numpy_types(self):
        payload = {
            "nan": np.nan,
            "pos_inf": np.float32(np.inf),
            "neg_inf": float("-inf"),
            "array": np.array([1.0, np.nan, np.inf]),
            "integer": np.int64(3),
            "flag": np.bool_(True),
        }
        result = main.sanitize_for_json(payload)
        assert result == {
            "nan": None,
            "pos_inf": None,
            "neg_inf": None,
            "array": [1.0, None, None],
            "integer": 3,
            "flag": True,
        }
        json.dumps(result, allow_nan=False)
