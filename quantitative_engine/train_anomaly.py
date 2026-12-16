import json
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

try:
    from .ml_common import (
        ISOLATION_CONTAMINATION,
        ISOLATION_FEATURES,
        ISOLATION_METRICS_PATH,
        ISOLATION_MODEL_PATH,
        TRAINING_TICKERS,
        ensure_models_dir,
        fetch_ohlcv,
    )
except ImportError:
    from ml_common import (
        ISOLATION_CONTAMINATION,
        ISOLATION_FEATURES,
        ISOLATION_METRICS_PATH,
        ISOLATION_MODEL_PATH,
        TRAINING_TICKERS,
        ensure_models_dir,
        fetch_ohlcv,
    )


def build_features(ticker: str) -> pd.DataFrame:
    df = fetch_ohlcv(ticker, period="5y")
    if df.empty or len(df) < 30:
        return pd.DataFrame()

    df["returns"] = np.log(df["close"] / df["close"].shift(1))
    df["price_vol_10d"] = df["returns"].rolling(window=10).std()
    df["volume_ma20"] = df["volume"].rolling(window=20).mean()
    df["volume_ratio"] = df["volume"] / (df["volume_ma20"] + 1e-9)
    return df[ISOLATION_FEATURES].dropna()


def build_dataset() -> pd.DataFrame:
    frames = []
    for ticker in TRAINING_TICKERS:
        try:
            frame = build_features(ticker)
            if frame.empty:
                print(f"Skipped {ticker}: insufficient history")
            else:
                frames.append(frame)
        except Exception as exc:
            print(f"Skipped {ticker}: {exc}")

    if not frames:
        raise RuntimeError("No anomaly-detection training data could be downloaded.")
    return pd.concat(frames, ignore_index=True)


def main() -> None:
    ensure_models_dir()
    dataset = build_dataset()
    print(f"Training anomaly detector on {len(dataset)} rows across {len(TRAINING_TICKERS)} tickers...")

    scaler = StandardScaler()
    scaled = scaler.fit_transform(dataset[ISOLATION_FEATURES].to_numpy())

    model = IsolationForest(
        n_estimators=100,
        contamination=ISOLATION_CONTAMINATION,
        random_state=42,
    )
    model.fit(scaled)

    flags = model.predict(scaled) == -1
    flag_rate = float(np.mean(flags))
    training_date = datetime.now(timezone.utc).isoformat()

    joblib.dump(
        {
            "model": model,
            "scaler": scaler,
            "features": ISOLATION_FEATURES,
            "contamination": ISOLATION_CONTAMINATION,
            "training_date": training_date,
        },
        ISOLATION_MODEL_PATH,
    )

    metrics_payload = {
        "model": "StandardScaler + IsolationForest",
        "training_date": training_date,
        "universe": TRAINING_TICKERS,
        "features": ISOLATION_FEATURES,
        "training_rows": int(len(dataset)),
        "contamination": ISOLATION_CONTAMINATION,
        "contamination_note": "Explicit assumption: roughly 5% of trading days are anomalous; there are no anomaly labels.",
        "standardized": True,
        "flag_rate": round(flag_rate, 6),
        "flagged_rows": int(np.sum(flags)),
        "n_estimators": 100,
        "random_state": 42,
    }
    with open(ISOLATION_METRICS_PATH, "w", encoding="utf-8") as handle:
        json.dump(metrics_payload, handle, indent=2)

    print(f"Training flag rate: {flag_rate:.4%} ({int(np.sum(flags))}/{len(dataset)})")
    print(f"Saved {ISOLATION_MODEL_PATH}")
    print(f"Saved {ISOLATION_METRICS_PATH}")


if __name__ == "__main__":
    main()
