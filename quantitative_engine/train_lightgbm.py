import json
from datetime import datetime, timezone

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import accuracy_score, log_loss, roc_auc_score
from sklearn.model_selection import TimeSeriesSplit
from ta.momentum import RSIIndicator
from ta.trend import MACD
from ta.volatility import AverageTrueRange, BollingerBands

try:
    from .ml_common import (
        FEATURE_COLS,
        HORIZON_DAYS,
        LIGHTGBM_METRICS_PATH,
        LIGHTGBM_MODEL_PATH,
        TRAINING_TICKERS,
        ensure_models_dir,
        fetch_ohlcv,
    )
except ImportError:
    from ml_common import (
        FEATURE_COLS,
        HORIZON_DAYS,
        LIGHTGBM_METRICS_PATH,
        LIGHTGBM_MODEL_PATH,
        TRAINING_TICKERS,
        ensure_models_dir,
        fetch_ohlcv,
    )

CV_SPLITS = 5
CALIBRATION_FOLDS = 3


def build_features(ticker: str) -> pd.DataFrame:
    print(f"Fetching {ticker}...")
    df = fetch_ohlcv(ticker, period="5y")

    if df.empty or len(df) < 100:
        return pd.DataFrame()

    df["rsi"] = RSIIndicator(close=df["close"], window=14).rsi()

    macd = MACD(close=df["close"], window_fast=12, window_slow=26, window_sign=9)
    df["macd"] = macd.macd()
    df["macd_signal"] = macd.macd_signal()
    df["macd_diff"] = df["macd"] - df["macd_signal"]

    bb = BollingerBands(close=df["close"], window=20, window_dev=2)
    df["bb_upper"] = bb.bollinger_hband()
    df["bb_lower"] = bb.bollinger_lband()
    df["bb_width"] = df["bb_upper"] - df["bb_lower"]
    df["bb_position"] = (df["close"] - df["bb_lower"]) / (df["bb_width"] + 1e-9)

    df["atr"] = AverageTrueRange(
        high=df["high"], low=df["low"], close=df["close"], window=14
    ).average_true_range()
    df["atr_pct"] = df["atr"] / df["close"]

    df["returns"] = np.log(df["close"] / df["close"].shift(1))
    df["vol_10d"] = df["returns"].rolling(10).std()

    df["volume_ma20"] = df["volume"].rolling(20).mean()
    df["volume_ratio"] = df["volume"] / (df["volume_ma20"] + 1e-9)

    # Target: direction of the close HORIZON_DAYS trading days later.
    df["future_return"] = df["close"].shift(-HORIZON_DAYS) / df["close"] - 1
    df["target"] = (df["future_return"] > 0).astype(int)

    dates = pd.to_datetime(df.index)
    if dates.tz is not None:
        dates = dates.tz_convert(None)
    df["date"] = dates.normalize()
    df["ticker"] = ticker

    return df[FEATURE_COLS + ["target", "ticker", "date"]].dropna().reset_index(drop=True)


def build_dataset() -> pd.DataFrame:
    frames = []
    for ticker in TRAINING_TICKERS:
        try:
            frame = build_features(ticker)
            if not frame.empty:
                frames.append(frame)
            else:
                print(f"Skipped {ticker}: insufficient history")
        except Exception as exc:
            print(f"Skipped {ticker}: {exc}")

    if not frames:
        raise RuntimeError("No training data could be downloaded for any ticker.")

    combined = pd.concat(frames, ignore_index=True)
    return combined.sort_values(["date", "ticker"]).reset_index(drop=True)


def _safe_round(value, digits: int = 6):
    if value is None:
        return None
    value = float(value)
    if not np.isfinite(value):
        return None
    return round(value, digits)


def walk_forward_splits(df: pd.DataFrame, n_splits: int = CV_SPLITS):
    """Yield date-based walk-forward splits with a gap equal to the horizon.

    Splitting happens on unique trading dates so the 30-ticker universe does
    not let adjacent same-date rows leak across the boundary. The gap excludes
    the last HORIZON_DAYS dates from training before each test window, so training
    labels cannot depend on prices inside the test window.
    """
    unique_dates = np.sort(df["date"].unique())
    splitter = TimeSeriesSplit(n_splits=n_splits, gap=HORIZON_DAYS)

    for fold, (train_date_idx, test_date_idx) in enumerate(splitter.split(unique_dates), start=1):
        train_dates = set(unique_dates[train_date_idx])
        test_dates = set(unique_dates[test_date_idx])
        train_df = df[df["date"].isin(train_dates)]
        test_df = df[df["date"].isin(test_dates)]
        yield fold, train_df, test_df


def make_classifier() -> CalibratedClassifierCV:
    base_model = lgb.LGBMClassifier(
        n_estimators=300,
        learning_rate=0.05,
        max_depth=6,
        num_leaves=31,
        random_state=42,
        verbose=-1,
    )
    return CalibratedClassifierCV(base_model, method="sigmoid", cv=CALIBRATION_FOLDS)


def evaluate_fold(fold: int, train_df: pd.DataFrame, test_df: pd.DataFrame) -> dict:
    x_train = train_df[FEATURE_COLS]
    y_train = train_df["target"].to_numpy()
    x_test = test_df[FEATURE_COLS]
    y_test = test_df["target"].to_numpy()

    model = make_classifier()
    model.fit(x_train, y_train)

    y_prob = model.predict_proba(x_test)[:, 1]
    y_pred = (y_prob >= 0.5).astype(int)

    accuracy = accuracy_score(y_test, y_pred)
    log_loss_value = log_loss(y_test, y_prob, labels=[0, 1])
    if len(np.unique(y_test)) == 2:
        roc_auc = roc_auc_score(y_test, y_prob)
    else:
        roc_auc = None

    train_base_rate = float(np.mean(y_train))
    majority_class = int(train_base_rate >= 0.5)
    baseline_pred = np.full(len(y_test), majority_class)
    baseline_prob = np.full(len(y_test), train_base_rate)
    baseline_accuracy = accuracy_score(y_test, baseline_pred)
    baseline_log_loss = log_loss(y_test, baseline_prob, labels=[0, 1])

    return {
        "fold": fold,
        "train_rows": int(len(train_df)),
        "test_rows": int(len(test_df)),
        "train_start": str(train_df["date"].min().date()),
        "train_end": str(train_df["date"].max().date()),
        "test_start": str(test_df["date"].min().date()),
        "test_end": str(test_df["date"].max().date()),
        "accuracy": _safe_round(accuracy, 6),
        "roc_auc": _safe_round(roc_auc, 6),
        "log_loss": _safe_round(log_loss_value, 6),
        "majority_baseline_accuracy": _safe_round(baseline_accuracy, 6),
        "majority_baseline_log_loss": _safe_round(baseline_log_loss, 6),
        "train_majority_class": majority_class,
    }


def mean_metric(folds: list[dict], key: str):
    values = [fold[key] for fold in folds if fold.get(key) is not None]
    if not values:
        return None
    return _safe_round(float(np.mean(values)), 6)


def main() -> None:
    ensure_models_dir()
    combined = build_dataset()
    print(f"Total training rows: {len(combined)} across {combined['ticker'].nunique()} tickers")
    print(f"Unique trading dates: {combined['date'].nunique()}")

    folds = []
    for fold, train_df, test_df in walk_forward_splits(combined):
        metrics = evaluate_fold(fold, train_df, test_df)
        folds.append(metrics)
        print(
            f"Fold {fold}: accuracy={metrics['accuracy']:.4f} "
            f"roc_auc={metrics['roc_auc']} log_loss={metrics['log_loss']:.4f} "
            f"baseline_acc={metrics['majority_baseline_accuracy']:.4f} "
            f"baseline_log_loss={metrics['majority_baseline_log_loss']:.4f}"
        )

    mean_metrics = {
        "accuracy": mean_metric(folds, "accuracy"),
        "roc_auc": mean_metric(folds, "roc_auc"),
        "log_loss": mean_metric(folds, "log_loss"),
        "majority_baseline_accuracy": mean_metric(folds, "majority_baseline_accuracy"),
        "majority_baseline_log_loss": mean_metric(folds, "majority_baseline_log_loss"),
    }
    print(
        f"Mean: accuracy={mean_metrics['accuracy']:.4f} "
        f"roc_auc={mean_metrics['roc_auc']} log_loss={mean_metrics['log_loss']:.4f} "
        f"baseline_acc={mean_metrics['majority_baseline_accuracy']:.4f} "
        f"baseline_log_loss={mean_metrics['majority_baseline_log_loss']:.4f}"
    )

    training_date = datetime.now(timezone.utc).isoformat()

    print("Training final calibrated model on all rows...")
    final_model = make_classifier()
    final_model.fit(combined[FEATURE_COLS], combined["target"].to_numpy())

    joblib.dump(
        {
            "model": final_model,
            "features": FEATURE_COLS,
            "prediction_horizon_days": HORIZON_DAYS,
            "calibration": "sigmoid",
            "training_date": training_date,
        },
        LIGHTGBM_MODEL_PATH,
    )

    metrics_payload = {
        "model": "CalibratedClassifierCV(LGBMClassifier, method=sigmoid)",
        "target": f"close[t+{HORIZON_DAYS}] > close[t] (1=up, 0=down)",
        "prediction_horizon_days": HORIZON_DAYS,
        "training_date": training_date,
        "universe": TRAINING_TICKERS,
        "features": FEATURE_COLS,
        "training_rows": int(len(combined)),
        "unique_dates": int(combined["date"].nunique()),
        "calibration": {"method": "sigmoid", "cv_folds": CALIBRATION_FOLDS},
        "cv": {
            "method": "TimeSeriesSplit on unique trading dates",
            "n_splits": CV_SPLITS,
            "gap_unique_dates": HORIZON_DAYS,
            "folds": folds,
            "mean": mean_metrics,
        },
    }
    with open(LIGHTGBM_METRICS_PATH, "w", encoding="utf-8") as handle:
        json.dump(metrics_payload, handle, indent=2)

    print(f"Saved {LIGHTGBM_MODEL_PATH}")
    print(f"Saved {LIGHTGBM_METRICS_PATH}")


if __name__ == "__main__":
    main()
