import os
import warnings
import json
from pathlib import Path

import joblib
import numpy as np
import shap

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import yfinance as yf
import pandas as pd
import time
from datetime import datetime, timezone

from ta.momentum import RSIIndicator
from ta.trend import MACD
from ta.volatility import BollingerBands, AverageTrueRange

try:
    from . import backtest as backtest_engine
except ImportError:
    import backtest as backtest_engine

from contextlib import asynccontextmanager
import asyncio

# Replace the lifespan function with this simple version
@asynccontextmanager
async def lifespan(app: FastAPI):
    print("[Startup] Engine ready.")
    yield
    # Runs on shutdown — nothing to clean up

app = FastAPI(
    title="AlphaQuant Advanced Macro Engine",
    version="3.0.0",
    lifespan=lifespan
)
# --- CORS ---
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Constants ---
YIELD_THRESHOLD = 4.20
VIX_THRESHOLD = 20.0
CACHE_DURATION_SECONDS = 900

RSI_WINDOW = 14
MACD_FAST = 12
MACD_SLOW = 26
MACD_SIGNAL_WINDOW = 9
BB_WINDOW = 20
BB_STD = 2
ATR_WINDOW = 14
MIN_HISTORY_BARS = 60
VOLUME_SPIKE_MULTIPLIER = 1.5
ATR_VOLATILITY_THRESHOLD = 0.03

# --- Caches ---
MACRO_CACHE: dict = {"data": None, "expiry": 0}
OPTIONS_CACHE: dict = {"data": None, "expiry": 0}

# --- Model artifact paths (relative to this file, not the working directory) ---
BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"

DEFAULT_FEATURE_COLS = [
    "rsi",
    "macd_diff",
    "bb_position",
    "bb_width",
    "atr_pct",
    "vol_10d",
    "volume_ratio",
]
DEFAULT_ANOMALY_FEATURES = ["price_vol_10d", "volume_ratio"]


def _load_json(path: Path) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except Exception:
        return {}


def _safe_float(value, default: float = 0.0) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if np.isfinite(number) else default


def sanitize_for_json(obj):
    """Recursively convert numpy types and non-finite floats into JSON-safe values."""
    if isinstance(obj, dict):
        return {str(key): sanitize_for_json(value) for key, value in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [sanitize_for_json(value) for value in obj]
    if isinstance(obj, np.ndarray):
        return sanitize_for_json(obj.tolist())
    if isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    if isinstance(obj, (np.integer, int)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        number = float(obj)
        return number if np.isfinite(number) else None
    if obj is pd.NA or obj is pd.NaT:
        return None
    return obj


def get_options_put_call_ratio() -> dict:
    current_time = time.time()
    if OPTIONS_CACHE["data"] and current_time < OPTIONS_CACHE["expiry"]:
        return OPTIONS_CACHE["data"]

    fallback = {"put_call_ratio": 1.0, "options_regime": "NEUTRAL"}

    try:
        import requests
        csv_url = "https://www.cboe.com/publish/scheduledtask/mktdata/datahouse/totalpc.csv"
        res = requests.get(csv_url, headers={"User-Agent": "Mozilla/5.0"}, timeout=5)

        if res.status_code == 200:
            lines = [l for l in res.text.strip().split("\n") if l.strip()]
            # Skip header lines — find first line that starts with a date
            data_lines = [l for l in lines if l[0].isdigit()]
            if data_lines:
                last = data_lines[-1].split(",")
                ratio = float(last[1])
                if not np.isfinite(ratio):
                    return fallback
                regime = (
                    "BEARISH_HEDGING" if ratio > 1.0
                    else "BULLISH_COMPLACENCY" if ratio < 0.7
                    else "NEUTRAL"
                )
                result = {"put_call_ratio": round(ratio, 3), "options_regime": regime}
                OPTIONS_CACHE["data"] = result
                OPTIONS_CACHE["expiry"] = current_time + 1800
                return result

    except Exception as e:
        print(f"[Options] Put/call fetch failed: {e}")

    return fallback
# =============================================================================
# REQUEST SCHEMA
# =============================================================================

# Load calibrated LightGBM model at startup
lgbm_model = None
lgbm_features: list[str] = []
lgbm_training_date = None
try:
    lgbm_payload = joblib.load(MODELS_DIR / "lightgbm_model.pkl")
    if isinstance(lgbm_payload, dict):
        lgbm_model = lgbm_payload.get("model")
        lgbm_features = lgbm_payload.get("features", DEFAULT_FEATURE_COLS)
        lgbm_training_date = lgbm_payload.get("training_date")
    else:
        lgbm_model = lgbm_payload
        lgbm_features = DEFAULT_FEATURE_COLS
    print("[LightGBM] Calibrated model loaded successfully.")
except Exception as e:
    print(f"[LightGBM] Model not found - run train_lightgbm.py first. {e}")

lgbm_metrics = _load_json(MODELS_DIR / "lightgbm_metrics.json")
if lgbm_training_date is None:
    lgbm_training_date = lgbm_metrics.get("training_date")

# Load Isolation Forest and its scaler; degrade gracefully if missing
anomaly_detector = None
anomaly_scaler = None
anomaly_features: list[str] = DEFAULT_ANOMALY_FEATURES
try:
    anomaly_payload = joblib.load(MODELS_DIR / "isolation_forest_model.pkl")
    if isinstance(anomaly_payload, dict):
        anomaly_detector = anomaly_payload.get("model")
        anomaly_scaler = anomaly_payload.get("scaler")
        anomaly_features = anomaly_payload.get("features", DEFAULT_ANOMALY_FEATURES)
    else:
        anomaly_detector = anomaly_payload
    print("[IsolationForest] Model loaded successfully.")
except Exception as e:
    print(f"[IsolationForest] Model not found - run train_anomaly.py first. {e}")

anomaly_metrics = _load_json(MODELS_DIR / "isolation_forest_metrics.json")
class AnalyzeRequest(BaseModel):
    ticker: str
    news: str = ""


class BacktestRequest(BaseModel):
    ticker: str = "SPY"
    start_date: str = "2018-01-01"
    end_date: str | None = None
    upper_threshold: float = 60.0
    cost_bps: float = 10.0


# =============================================================================
# NEWS SENTIMENT (KEYWORD LEXICON)
# =============================================================================

def compute_lexicon_sentiment(news_text: str) -> float:
    """
    Keyword-lexicon sentiment over the provided news text.
    Returns -1.0 to +1.0
    """
    if not news_text or not news_text.strip():
        return 0.0

    text = news_text.lower()

    positive_words = [
        "surge", "rally", "gain", "growth", "beat", "strong", "bullish",
        "upgrade", "record", "profit", "revenue", "outperform", "buy",
        "positive", "rise", "boost", "high", "up", "soar", "jump"
    ]
    negative_words = [
        "fall", "drop", "decline", "loss", "miss", "weak", "bearish",
        "downgrade", "sell", "negative", "crash", "low", "down", "plunge",
        "cut", "risk", "concern", "fear", "recession", "layoff"
    ]

    pos = sum(1 for w in positive_words if w in text)
    neg = sum(1 for w in negative_words if w in text)
    total = pos + neg

    if total == 0:
        return 0.0

    return round((pos - neg) / total, 4)
# =============================================================================
# MACRO ENGINE
# =============================================================================

def get_macro_regime_telemetry() -> dict:
    """
    Fetches US 10Y Treasury Yield, VIX, and DXY (Dollar Index).
    Cached for 15 minutes to reduce external API pressure.
    """
    current_time = time.time()
    if MACRO_CACHE["data"] and current_time < MACRO_CACHE["expiry"]:
        return MACRO_CACHE["data"]

    fallback = {
        "us_10y_yield": 4.25,
        "vix_close": 18.5,
        "dxy": 104.0,
        "liquidity_regime": "RESTRICTIVE_LIQUIDITY",
        "volatility_regime": "RISK_ON",
        "dxy_regime": "STRONG_DOLLAR"
    }

    try:
        tnx_data = yf.Ticker("^TNX").history(period="5d")
        vix_data = yf.Ticker("^VIX").history(period="5d")
        dxy_data = yf.Ticker("DX-Y.NYB").history(period="5d")

        if (
            tnx_data.empty or vix_data.empty
            or "Close" not in tnx_data.columns
            or "Close" not in vix_data.columns
        ):
            return fallback

        current_yield = float(tnx_data["Close"].iloc[-1])
        current_vix = float(vix_data["Close"].iloc[-1])

        # DXY is optional — degrade gracefully if unavailable
        current_dxy = 104.0
        if not dxy_data.empty and "Close" in dxy_data.columns:
            dxy_val = dxy_data["Close"].iloc[-1]
            if not pd.isna(dxy_val):
                current_dxy = float(dxy_val)

        if pd.isna(current_yield) or pd.isna(current_vix):
            return fallback

        result = {
            "us_10y_yield": round(current_yield, 2),
            "vix_close": round(current_vix, 2),
            "dxy": round(current_dxy, 2),
            "liquidity_regime": (
                "RESTRICTIVE_LIQUIDITY" if current_yield > YIELD_THRESHOLD
                else "EXPANSIVE_ACCOMMODATION"
            ),
            "volatility_regime": "RISK_OFF" if current_vix > VIX_THRESHOLD else "RISK_ON",
            "dxy_regime": "STRONG_DOLLAR" if current_dxy > 104 else "WEAK_DOLLAR"
        }

        MACRO_CACHE["data"] = result
        MACRO_CACHE["expiry"] = current_time + CACHE_DURATION_SECONDS
        return result

    except Exception:
        return fallback

# =============================================================================
# SCORING ENGINE
# =============================================================================

def calculate_composite_score(
    rsi: float,
    macd_signal: str,
    bb_position: str,
    macro: dict,
    lexicon_score: float,
    options_data: dict
) -> int:
    weights = {"rsi": 0.20, "macd": 0.20, "bb": 0.15, "lexicon": 0.20, "macro": 0.10, "options": 0.15}

    if rsi <= 30:
        rsi_score = 1.0
    elif rsi >= 70:
        rsi_score = -1.0
    else:
        rsi_score = 1.0 - 2.0 * ((rsi - 30) / 40)

    macd_score = 1.0 if macd_signal == "BULLISH" else (-1.0 if macd_signal == "BEARISH" else 0.0)
    bb_score = 1.0 if bb_position == "OVERSOLD" else (-1.0 if bb_position == "OVERBOUGHT" else 0.0)
    lexicon_clamped = max(min(float(lexicon_score), 1.0), -1.0)

    # DXY: strong dollar is bearish for commodities and emerging markets
    dxy_regime = macro.get("dxy_regime", "NEUTRAL")
    macro_score = -0.5 if dxy_regime == "STRONG_DOLLAR" else 0.5

    # Options flow: high put/call = bearish hedging = contrarian buy signal
    options_regime = options_data.get("options_regime", "NEUTRAL")
    options_score = (
        1.0 if options_regime == "BEARISH_HEDGING"
        else -0.5 if options_regime == "BULLISH_COMPLACENCY"
        else 0.0
    )

    base = (
        rsi_score * weights["rsi"]
        + macd_score * weights["macd"]
        + bb_score * weights["bb"]
        + lexicon_clamped * weights["lexicon"]
        + macro_score * weights["macro"]
        + options_score * weights["options"]
    )

    score = ((base + 1) / 2) * 100

    if macro["liquidity_regime"] == "RESTRICTIVE_LIQUIDITY":
        score *= 0.93
    elif macro["liquidity_regime"] == "EXPANSIVE_ACCOMMODATION":
        score *= 1.07

    if macro["volatility_regime"] == "RISK_OFF":
        score *= 0.90
    elif macro["volatility_regime"] == "RISK_ON":
        score *= 1.03

    return max(min(int(score), 95), 1)
# =============================================================================
# ANOMALY DETECTION
# =============================================================================

def compute_anomaly_flag(df: pd.DataFrame) -> bool:
    """
    Real Isolation Forest anomaly detection.
    Features match train_anomaly.py exactly - standardized log return vol + volume ratio.
    Falls back to False if model not loaded or data insufficient.
    """
    if anomaly_detector is None:
        return False

    try:
        df = df.copy()
        df["returns"] = np.log(df["close"] / df["close"].shift(1))
        df["price_vol_10d"] = df["returns"].rolling(window=10).std()
        df["volume_ma20"] = df["volume"].rolling(window=20).mean()
        df["volume_ratio"] = df["volume"] / df["volume_ma20"]

        latest = df.iloc[-1]
        feature_values = {
            "price_vol_10d": float(latest["price_vol_10d"]),
            "volume_ratio": float(latest["volume_ratio"]),
        }
        vector = np.array(
            [[feature_values.get(name, np.nan) for name in anomaly_features]],
            dtype=float,
        )
        if np.isnan(vector).any():
            return False
        if anomaly_scaler is not None:
            vector = anomaly_scaler.transform(vector)
        prediction = anomaly_detector.predict(vector)[0]
        return bool(prediction == -1)

    except Exception as e:
        print(f"[IsolationForest] Inference failed: {e}")
        return False


FEATURE_LABELS = {
    "rsi": "RSI",
    "macd_diff": "MACD",
    "bb_position": "BOLLINGER",
    "bb_width": "BB_WIDTH",
    "atr_pct": "ATR",
    "vol_10d": "VOLATILITY",
    "volume_ratio": "VOLUME",
}

_shap_explainer = None
_shap_tree_model = None


def _extract_tree_model(model):
    """Return the underlying tree estimator from a calibrated classifier."""
    calibrated = getattr(model, "calibrated_classifiers_", None)
    if calibrated:
        first = calibrated[0]
        estimator = getattr(first, "estimator", None)
        if estimator is None:
            estimator = getattr(first, "base_estimator", None)
        if estimator is not None:
            return estimator
    return model


def _get_shap_explainer():
    global _shap_explainer, _shap_tree_model
    if lgbm_model is None:
        return None
    tree_model = _extract_tree_model(lgbm_model)
    if _shap_explainer is None or _shap_tree_model is not tree_model:
        _shap_explainer = shap.TreeExplainer(tree_model)
        _shap_tree_model = tree_model
    return _shap_explainer


def _build_feature_frame(
    rsi: float,
    macd_diff: float,
    bb_position: float,
    bb_width: float,
    atr_pct: float,
    vol_10d: float,
    volume_ratio: float,
) -> pd.DataFrame:
    values = {
        "rsi": rsi,
        "macd_diff": macd_diff,
        "bb_position": bb_position,
        "bb_width": bb_width,
        "atr_pct": atr_pct,
        "vol_10d": vol_10d,
        "volume_ratio": volume_ratio,
    }
    features = lgbm_features or DEFAULT_FEATURE_COLS
    return pd.DataFrame(
        [[_safe_float(values.get(name, 0.0), 0.0) for name in features]],
        columns=features,
    )


def compute_prob_up(
    rsi: float,
    macd_diff: float,
    bb_position: float,
    bb_width: float,
    atr_pct: float,
    vol_10d: float,
    volume_ratio: float,
):
    """Calibrated probability that the close is higher in HORIZON_DAYS days."""
    if lgbm_model is None:
        return None
    try:
        frame = _build_feature_frame(
            rsi, macd_diff, bb_position, bb_width, atr_pct, vol_10d, volume_ratio
        )
        probability = float(lgbm_model.predict_proba(frame)[0][1])
        if not np.isfinite(probability):
            return None
        return round(probability, 4)
    except Exception as e:
        print(f"[LightGBM] Probability inference failed: {e}")
        return None


def _positive_class_shap_values(raw_shap, n_features: int) -> np.ndarray:
    """Extract one positive-class SHAP vector across shap output shapes."""
    if isinstance(raw_shap, list):
        if not raw_shap:
            raise ValueError("SHAP returned an empty list")
        values = np.asarray(raw_shap[-1], dtype=float)
    else:
        values = np.asarray(raw_shap, dtype=float)

    if values.ndim == 3:
        if values.shape[-1] == n_features and values.shape[0] > 1:
            values = values[-1, 0]
        elif values.shape[1] == n_features and values.shape[-1] > 1:
            values = values[0, :, -1]
        elif values.shape[0] == 1:
            values = values[0]
        else:
            values = values[0]

    if values.ndim == 2:
        if values.shape[0] == 1 and values.shape[1] >= n_features:
            values = values[0]
        elif values.shape[1] == 1 and values.shape[0] == n_features:
            values = values[:, 0]
        elif values.shape[0] > 1 and values.shape[1] == n_features:
            values = values[-1]
        elif values.shape[0] == 1:
            values = values[0]
        else:
            values = values[0]

    values = np.ravel(values)
    if values.size < n_features:
        values = np.pad(values, (0, n_features - values.size))
    return values[:n_features]


def compute_feature_importance(
    rsi: float,
    macd_diff: float,
    bb_position: float,
    bb_width: float,
    atr_pct: float,
    vol_10d: float,
    volume_ratio: float,
) -> list[str]:
    """
    Rank features by absolute SHAP value for the current row.
    SHAP values are computed from the tree estimator inside the calibrated model.
    Falls back to a rule-based ranking if the model is unavailable.
    """
    if lgbm_model is None:
        scores = {
            "RSI": abs(rsi - 50) / 20.0,
            "MACD": min(abs(macd_diff), 1.0),
            "BOLLINGER": abs(bb_position - 0.5) * 2,
            "ATR": min(atr_pct / 0.03, 1.0),
            "VOLUME": min(volume_ratio / 2.0, 1.0),
        }
        return [k for k, _ in sorted(scores.items(), key=lambda x: x[1], reverse=True)]

    try:
        frame = _build_feature_frame(
            rsi, macd_diff, bb_position, bb_width, atr_pct, vol_10d, volume_ratio
        )
        explainer = _get_shap_explainer()
        feature_names = list(frame.columns)
        with warnings.catch_warnings():
            warnings.filterwarnings(
                "ignore",
                message="LightGBM binary classifier with TreeExplainer shap values output has changed to a list of ndarray",
                category=UserWarning,
            )
            raw_shap = explainer.shap_values(frame)

        shap_row = _positive_class_shap_values(raw_shap, len(feature_names))
        shap_row = np.nan_to_num(shap_row, nan=0.0, posinf=0.0, neginf=0.0)

        ranked = sorted(
            zip(feature_names, np.abs(shap_row)),
            key=lambda item: item[1],
            reverse=True,
        )
        return [FEATURE_LABELS.get(feat, feat.upper()) for feat, _ in ranked]

    except Exception as e:
        print(f"[LightGBM] SHAP inference failed: {e}")
        return ["RSI", "MACD", "ATR", "VOLUME", "BOLLINGER"]

# =============================================================================
# INDICATOR COMPUTATION
# =============================================================================

def compute_indicators(df: pd.DataFrame) -> pd.DataFrame:
    df["rsi"] = RSIIndicator(close=df["close"], window=RSI_WINDOW).rsi()

    macd_obj = MACD(
        close=df["close"],
        window_fast=MACD_FAST,
        window_slow=MACD_SLOW,
        window_sign=MACD_SIGNAL_WINDOW
    )
    df["macd"] = macd_obj.macd()
    df["macd_signal"] = macd_obj.macd_signal()

    bb_obj = BollingerBands(close=df["close"], window=BB_WINDOW, window_dev=BB_STD)
    df["bb_upper"] = bb_obj.bollinger_hband()
    df["bb_lower"] = bb_obj.bollinger_lband()

    df["atr"] = AverageTrueRange(
        high=df["high"], low=df["low"], close=df["close"], window=ATR_WINDOW
    ).average_true_range()

    return df


def compute_macd_status(recent_window: pd.DataFrame) -> str:
    bullish = (recent_window["macd"] > recent_window["macd_signal"]).sum()
    bearish = (recent_window["macd"] < recent_window["macd_signal"]).sum()
    if bullish >= 2:
        return "BULLISH"
    if bearish >= 2:
        return "BEARISH"
    return "NEUTRAL"


def compute_bollinger_zone(live_price: float, bb_upper: float, bb_lower: float) -> str:
    if not pd.isna(bb_upper) and live_price >= bb_upper:
        return "OVERBOUGHT"
    if not pd.isna(bb_lower) and live_price <= bb_lower:
        return "OVERSOLD"
    return "NEUTRAL"


def compute_volume_signal(df: pd.DataFrame) -> dict:
    if "volume" not in df.columns or df["volume"].isna().all():
        return {"signal": "UNAVAILABLE", "latest": 0, "avg_20d": 0}

    avg_20d = df["volume"].iloc[-20:].mean()
    latest = float(df.iloc[-1]["volume"])

    avg_20d_safe = avg_20d if not pd.isna(avg_20d) else 0.0
    latest_safe = latest if not pd.isna(latest) else 0.0

    signal = (
        "HIGH_CONVICTION"
        if avg_20d_safe > 0 and latest_safe > avg_20d_safe * VOLUME_SPIKE_MULTIPLIER
        else "LOW_CONVICTION"
    )
    return {
        "signal": signal,
        "latest": int(latest_safe),
        "avg_20d": int(avg_20d_safe)
    }


# =============================================================================
# ROUTES
# =============================================================================

@app.get("/")
async def root():
    return {
        "status": "healthy",
        "engine": "AlphaQuant Core API v3",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }


@app.get("/api/v1/model-info")
async def model_info():
    universe = lgbm_metrics.get("universe") or []
    features = lgbm_features or lgbm_metrics.get("features") or []
    return {
        "training_date": lgbm_training_date,
        "universe": universe,
        "cv_metrics": lgbm_metrics.get("cv", {}),
        "features": features,
        "target": lgbm_metrics.get("target"),
        "prediction_horizon_days": lgbm_metrics.get("prediction_horizon_days"),
        "calibration": lgbm_metrics.get("calibration"),
        "model_loaded": lgbm_model is not None,
        "anomaly": {
            "training_date": anomaly_metrics.get("training_date"),
            "contamination": anomaly_metrics.get("contamination"),
            "flag_rate": anomaly_metrics.get("flag_rate"),
            "features": anomaly_metrics.get("features", anomaly_features),
        },
    }


@app.get("/api/v1/macro")
async def macro_telemetry():
    macro = get_macro_regime_telemetry()
    options_data = get_options_put_call_ratio()
    return sanitize_for_json({
        **macro,
        "put_call_ratio": options_data["put_call_ratio"],
        "options_regime": options_data["options_regime"],
    })


@app.post("/api/v1/analyze")
async def analyze_asset(body: AnalyzeRequest):
    try:
        asset_ticker = body.ticker.upper().strip()
        news_context = body.news

        try:
            df = yf.Ticker(asset_ticker).history(period="1y")
        except Exception as e:
            raise HTTPException(status_code=503, detail=f"Market data fetch failed: {str(e)}")

        if anomaly_detector is None:
            print("[WARNING] Isolation Forest not loaded — anomaly_flag will return False.")

        df.columns = [col.lower() for col in df.columns]
        if df.empty or "close" not in df.columns:
            raise HTTPException(
                status_code=404,
                detail=f"Ticker '{asset_ticker}' returned insufficient history ({len(df)} bars)."
            )

        required_columns = [col for col in ("close", "high", "low") if col in df.columns]
        df = df.dropna(subset=required_columns)
        if df.empty or len(df) < MIN_HISTORY_BARS:
            raise HTTPException(
                status_code=404,
                detail=f"Ticker '{asset_ticker}' returned insufficient history ({len(df)} bars)."
            )

        df = compute_indicators(df)

        latest_row = df.iloc[-1]
        recent_window = df.iloc[-3:]
        live_price = _safe_float(latest_row["close"], 0.0)

        rsi_val = _safe_float(latest_row["rsi"], 50.0)
        macd_status = compute_macd_status(recent_window)
        bollinger_zone = compute_bollinger_zone(
            live_price, latest_row["bb_upper"], latest_row["bb_lower"]
        )
        atr_val = _safe_float(latest_row["atr"], 0.0)
        volatility_profile = (
            "HIGH_VOLATILITY"
            if atr_val > (live_price * ATR_VOLATILITY_THRESHOLD)
            else "STABLE_COMPRESSION"
        )
        volume = compute_volume_signal(df)
        macro = get_macro_regime_telemetry()
        options_data = get_options_put_call_ratio()

        # --- Compute LightGBM input features ---
        bb_upper = latest_row["bb_upper"]
        bb_lower = latest_row["bb_lower"]
        bb_width = 0.0
        bb_position = 0.5
        if not pd.isna(bb_upper) and not pd.isna(bb_lower):
            upper = float(bb_upper)
            lower = float(bb_lower)
            if np.isfinite(upper) and np.isfinite(lower):
                bb_width = _safe_float(upper - lower, 0.0)
                if bb_width > 0:
                    bb_position = _safe_float(
                        (live_price - lower) / (bb_width + 1e-9), 0.5
                    )

        macd_val = latest_row["macd"]
        macd_sig = latest_row["macd_signal"]
        macd_diff = 0.0
        if not pd.isna(macd_val) and not pd.isna(macd_sig):
            macd_diff = _safe_float(float(macd_val) - float(macd_sig), 0.0)

        close_series = df["close"].astype(float)
        price_ratio = close_series / close_series.shift(1)
        returns_series = np.log(price_ratio.where(price_ratio > 0))
        returns_series = returns_series.replace([np.inf, -np.inf], np.nan)
        vol_10d = _safe_float(returns_series.iloc[-10:].std(), 0.0) if len(df) >= 10 else 0.0

        if "volume" in df.columns:
            volume_ma20 = df["volume"].iloc[-20:].astype(float).mean()
            latest_volume = float(latest_row["volume"])
        else:
            volume_ma20 = np.nan
            latest_volume = np.nan
        if np.isfinite(latest_volume) and np.isfinite(volume_ma20) and volume_ma20 > 0:
            volume_ratio = _safe_float(latest_volume / volume_ma20, 1.0)
        elif np.isfinite(latest_volume) and latest_volume == 0:
            volume_ratio = 0.0
        else:
            volume_ratio = 1.0

        atr_pct = _safe_float(atr_val / live_price, 0.0) if live_price > 0 else 0.0

        # --- ML layer ---
        lexicon_score = compute_lexicon_sentiment(news_context)
        anomaly_flag = compute_anomaly_flag(df)
        feature_ranking = compute_feature_importance(
            rsi_val, macd_diff, bb_position, bb_width,
            atr_pct, vol_10d, volume_ratio
        )
        prob_up = compute_prob_up(
            rsi_val, macd_diff, bb_position, bb_width,
            atr_pct, vol_10d, volume_ratio
        )

        score = calculate_composite_score(
            rsi_val, macd_status, bollinger_zone, macro, lexicon_score, options_data
        )

        response = {
            "status": "success",
            "ticker": asset_ticker,
            "live_price": round(live_price, 2),
            "composite_sentiment_score": score,
            "macro_telemetry": {
                **macro,
                "put_call_ratio": options_data["put_call_ratio"],
                "options_regime": options_data["options_regime"]
            },
                "execution_signals": {
                "rsi_value": round(rsi_val, 2),
                "macd_confirmed_status": macd_status,
                "bollinger_zone": bollinger_zone,
                "volume_conviction": volume["signal"]
            },
            "metrics": {
                "average_true_range": round(atr_val, 4),
                "volatility_profile": volatility_profile,
                "latest_volume": volume["latest"],
                "avg_20d_volume": volume["avg_20d"]
            },
            "ml_signals": {
                "lexicon_sentiment_score": lexicon_score,
                "prob_up": prob_up,
                "feature_importance_ranking": feature_ranking,
                "anomaly_flag": anomaly_flag
            }
        }
        return sanitize_for_json(response)

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Engine failure: {str(e)}")


@app.post("/api/v1/backtest")
async def backtest_asset(body: BacktestRequest):
    """Run a technical-only walk-forward backtest for a ticker and date range."""
    try:
        return backtest_engine.run_backtest(
            ticker=body.ticker,
            start_date=body.start_date,
            end_date=body.end_date,
            upper_threshold=body.upper_threshold,
            cost_bps=body.cost_bps,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Backtest data fetch failed: {str(e)}")
