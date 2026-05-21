from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import yfinance as yf
import pandas as pd
import time
from datetime import datetime, timezone

from ta.momentum import RSIIndicator
from ta.trend import MACD
from ta.volatility import BollingerBands, AverageTrueRange

app = FastAPI(title="AlphaQuant Advanced Macro Engine", version="2.0.0")

# --- CORS ---
ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "https://yourfrontend.vercel.app"  # Replace with your real domain before deploying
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

# --- In-memory macro cache (single-worker safe) ---
MACRO_CACHE: dict = {"data": None, "expiry": 0}


# =============================================================================
# MACRO ENGINE
# =============================================================================

def get_macro_regime_telemetry() -> dict:
    """
    Fetches US 10Y Treasury Yield (^TNX) and VIX (^VIX).
    Results are cached for 15 minutes to reduce external API calls.
    """
    current_time = time.time()
    if MACRO_CACHE["data"] and current_time < MACRO_CACHE["expiry"]:
        return MACRO_CACHE["data"]

    fallback_payload = {
        "us_10y_yield": 4.25,
        "vix_close": 18.5,
        "liquidity_regime": "RESTRICTIVE_LIQUIDITY",
        "volatility_regime": "RISK_ON"
    }

    try:
        tnx_data = yf.Ticker("^TNX").history(period="5d")
        vix_data = yf.Ticker("^VIX").history(period="5d")

        if (
            tnx_data.empty or vix_data.empty
            or "Close" not in tnx_data.columns
            or "Close" not in vix_data.columns
        ):
            return fallback_payload

        current_yield = float(tnx_data["Close"].iloc[-1])
        current_vix = float(vix_data["Close"].iloc[-1])

        if pd.isna(current_yield) or pd.isna(current_vix):
            return fallback_payload

        result = {
            "us_10y_yield": round(current_yield, 2),
            "vix_close": round(current_vix, 2),
            "liquidity_regime": (
                "RESTRICTIVE_LIQUIDITY" if current_yield > YIELD_THRESHOLD
                else "EXPANSIVE_ACCOMMODATION"
            ),
            "volatility_regime": "RISK_OFF" if current_vix > VIX_THRESHOLD else "RISK_ON"
        }

        MACRO_CACHE["data"] = result
        MACRO_CACHE["expiry"] = current_time + CACHE_DURATION_SECONDS
        return result

    except Exception:
        return fallback_payload


# =============================================================================
# SCORING ENGINE
# =============================================================================

def calculate_composite_score(
    rsi: float,
    macd_signal: str,
    bb_position: str,
    macro: dict
) -> int:
    """
    Weighted scoring across RSI, MACD, and Bollinger Bands,
    adjusted symmetrically for macro liquidity and volatility regime.
    Score is capped at 95 to prevent false certainty at extremes.
    """
    weights = {"rsi": 0.35, "macd": 0.35, "bb": 0.30}

    # RSI: oversold (+1) → overbought (-1), linear across 30–70
    if rsi <= 30:
        rsi_score = 1.0
    elif rsi >= 70:
        rsi_score = -1.0
    else:
        rsi_score = 1.0 - 2.0 * ((rsi - 30) / 40)

    macd_score = 1.0 if macd_signal == "BULLISH" else (-1.0 if macd_signal == "BEARISH" else 0.0)
    bb_score = 1.0 if bb_position == "OVERSOLD" else (-1.0 if bb_position == "OVERBOUGHT" else 0.0)

    base = (
        rsi_score * weights["rsi"]
        + macd_score * weights["macd"]
        + bb_score * weights["bb"]
    )

    # Map [-1, 1] → [0, 100]
    score = ((base + 1) / 2) * 100

    # Symmetric macro modifiers
    if macro["liquidity_regime"] == "RESTRICTIVE_LIQUIDITY":
        score *= 0.93
    elif macro["liquidity_regime"] == "EXPANSIVE_ACCOMMODATION":
        score *= 1.07

    if macro["volatility_regime"] == "RISK_OFF":
        score *= 0.90
    elif macro["volatility_regime"] == "RISK_ON":
        score *= 1.03

    # Cap at 95 — a score of 100 implies false certainty
    return max(min(int(score), 95), 1)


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
        "engine": "AlphaQuant Core API",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }


@app.get("/api/v1/analyze")
async def analyze_asset(query: str):
    try:
        asset_ticker = query.upper().strip()

        try:
            df = yf.Ticker(asset_ticker).history(period="1y")
        except Exception as e:
            raise HTTPException(
                status_code=503,
                detail=f"Upstream market data connection failed: {str(e)}"
            )

        if df.empty or len(df) < MIN_HISTORY_BARS:
            raise HTTPException(
                status_code=404,
                detail=f"Ticker '{asset_ticker}' returned empty or insufficient history ({len(df)} bars)."
            )

        df.columns = [col.lower() for col in df.columns]
        df = compute_indicators(df)

        latest_row = df.iloc[-1]
        recent_window = df.iloc[-3:]
        live_price = float(latest_row["close"])

        rsi_val = float(latest_row["rsi"]) if not pd.isna(latest_row["rsi"]) else 50.0
        macd_status = compute_macd_status(recent_window)
        bollinger_zone = compute_bollinger_zone(
            live_price,
            latest_row["bb_upper"],
            latest_row["bb_lower"]
        )
        atr_val = float(latest_row["atr"]) if not pd.isna(latest_row["atr"]) else 0.0
        volatility_profile = (
            "HIGH_VOLATILITY"
            if atr_val > (live_price * ATR_VOLATILITY_THRESHOLD)
            else "STABLE_COMPRESSION"
        )
        volume = compute_volume_signal(df)
        macro = get_macro_regime_telemetry()
        score = calculate_composite_score(rsi_val, macd_status, bollinger_zone, macro)

        return {
            "status": "success",
            "ticker": asset_ticker,
            "live_price": round(live_price, 2),
            "composite_sentiment_score": score,
            "macro_telemetry": macro,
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
            }
        }

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Engine pipeline failure: {str(e)}")
    





# Add to imports
from transformers import pipeline
import threading

# ---------------------------------------------------------------------------
# FinBERT — load once at startup, reuse on every request
# Heavy model — loading inside a request would add 10+ seconds of latency
# ---------------------------------------------------------------------------
_finbert = None
_finbert_lock = threading.Lock()

def get_finbert():
    global _finbert
    if _finbert is None:
        with _finbert_lock:
            if _finbert is None:  # double-check after acquiring lock
                print("Loading FinBERT model...")
                _finbert = pipeline(
                    "text-classification",
                    model="ProsusAI/finbert",
                    top_k=None  # returns all three scores: positive, negative, neutral
                )
                print("FinBERT ready.")
    return _finbert

def compute_finbert_score(news_text: str) -> float:
    """
    Runs FinBERT on the news context string.
    Returns a float from -1.0 (very negative) to +1.0 (very positive).
    Splits text into chunks since FinBERT has a 512 token limit.
    """
    if not news_text or news_text.strip() == "":
        return 0.0

    try:
        finbert = get_finbert()

        # Split into manageable chunks — FinBERT max is 512 tokens
        # ~400 chars is a safe character-level approximation
        chunks = [news_text[i:i+400] for i in range(0, min(len(news_text), 2000), 400)]
        
        chunk_scores = []
        for chunk in chunks:
            if not chunk.strip():
                continue
            results = finbert(chunk)[0]  # list of {label, score} dicts
            score_map = {r["label"].lower(): r["score"] for r in results}
            # Convert to scalar: positive=+1, negative=-1, weighted by confidence
            scalar = (
                score_map.get("positive", 0.0) * 1.0 +
                score_map.get("neutral", 0.0) * 0.0 +
                score_map.get("negative", 0.0) * -1.0
            )
            chunk_scores.append(scalar)

        if not chunk_scores:
            return 0.0

        return round(sum(chunk_scores) / len(chunk_scores), 4)

    except Exception as e:
        print(f"FinBERT inference failed: {e}")
        return 0.0