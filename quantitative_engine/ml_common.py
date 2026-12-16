from pathlib import Path

import pandas as pd
import yfinance as yf

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"

LIGHTGBM_MODEL_PATH = MODELS_DIR / "lightgbm_model.pkl"
LIGHTGBM_METRICS_PATH = MODELS_DIR / "lightgbm_metrics.json"
ISOLATION_MODEL_PATH = MODELS_DIR / "isolation_forest_model.pkl"
ISOLATION_METRICS_PATH = MODELS_DIR / "isolation_forest_metrics.json"

HORIZON_DAYS = 3

FEATURE_COLS = [
    "rsi",
    "macd_diff",
    "bb_position",
    "bb_width",
    "atr_pct",
    "vol_10d",
    "volume_ratio",
]

ISOLATION_FEATURES = ["price_vol_10d", "volume_ratio"]

# Explicit assumption: roughly 5% of trading days are treated as anomalous.
# There are no labels for "anomaly", so the contamination rate is a modeling
# choice and is stored alongside the saved model and metrics.
ISOLATION_CONTAMINATION = 0.05

# Liquid, US-listed tickers spanning broad market, mega-cap tech, semis,
# financials, healthcare, energy, and consumer/industrial sectors.
TRAINING_TICKERS = [
    "SPY", "QQQ", "IWM", "DIA",
    "AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "META", "TSLA", "AVGO",
    "AMD", "INTC", "TSM", "QCOM", "MU",
    "JPM", "BAC", "GS", "V",
    "JNJ", "LLY", "UNH", "PFE",
    "XOM", "CVX",
    "WMT", "COST", "HD",
]


def ensure_models_dir() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)


def fetch_ohlcv(ticker: str, period: str = "5y") -> pd.DataFrame:
    df = yf.Ticker(ticker).history(period=period)
    if df.empty:
        return df
    df = df.copy()
    df.columns = [str(column).lower() for column in df.columns]
    return df
