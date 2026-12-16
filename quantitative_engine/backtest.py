"""Walk-forward backtest of the technical-only composite score.

The live composite score combines RSI, MACD, Bollinger bands, keyword-lexicon
news sentiment, macro telemetry, and options flow. Historical news sentiment,
macro, and options data are not available here, so this module computes a
technical-only score from RSI, MACD, and Bollinger bands. It is a proxy for the
technical portion of the live score, not the full composite score.

Signals are computed from data at the close of bar t and executed at the open of
bar t+1. All indicators are causal (rolling/EMA over past bars only).
"""

from datetime import datetime, timezone
from typing import Optional

import numpy as np
import pandas as pd
import yfinance as yf
from ta.momentum import RSIIndicator
from ta.trend import MACD
from ta.volatility import BollingerBands

RSI_WINDOW = 14
MACD_FAST = 12
MACD_SLOW = 26
MACD_SIGNAL_WINDOW = 9
BB_WINDOW = 20
BB_STD = 2

# These mirror the technical weights in main.calculate_composite_score.
# The technical terms sum to 0.55, so the technical-only score renormalizes
# them to produce a 1-95 score comparable to the live composite scale.
RSI_WEIGHT = 0.20
MACD_WEIGHT = 0.20
BB_WEIGHT = 0.15
TECH_WEIGHT_TOTAL = RSI_WEIGHT + MACD_WEIGHT + BB_WEIGHT

TRADING_DAYS_PER_YEAR = 252
DISCLAIMER = "Past performance is not indicative of future results."


def _parse_date(value) -> Optional[pd.Timestamp]:
    if value is None:
        return None
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is not None:
        timestamp = timestamp.tz_localize(None)
    return timestamp.normalize()


def _normalize_frame(df: pd.DataFrame) -> pd.DataFrame:
    if df is None or df.empty:
        raise ValueError("No price history provided.")

    work = df.copy()
    work.columns = [str(column).lower() for column in work.columns]
    required = {"open", "high", "low", "close"}
    missing = required - set(work.columns)
    if missing:
        raise ValueError(f"Missing required columns: {sorted(missing)}")

    if not isinstance(work.index, pd.DatetimeIndex):
        raise ValueError("Price history must be indexed by date.")
    if work.index.tz is not None:
        work.index = work.index.tz_localize(None)
    work = work[~work.index.duplicated(keep="last")].sort_index()
    work = work.dropna(subset=["open", "high", "low", "close"])
    if work.empty:
        raise ValueError("No valid OHLC rows in price history.")
    return work


def compute_technical_scores(df: pd.DataFrame) -> pd.Series:
    """Compute the technical-only 1-95 score for every bar using causal indicators.

    Returns a Series aligned to df.index. Leading bars without enough history
    produce NaN. No future data is used at any bar.
    """
    work = df.copy()
    work.columns = [str(column).lower() for column in work.columns]

    rsi = RSIIndicator(close=work["close"], window=RSI_WINDOW).rsi()
    macd_obj = MACD(
        close=work["close"],
        window_fast=MACD_FAST,
        window_slow=MACD_SLOW,
        window_sign=MACD_SIGNAL_WINDOW,
    )
    macd = macd_obj.macd()
    macd_signal = macd_obj.macd_signal()

    bb_obj = BollingerBands(close=work["close"], window=BB_WINDOW, window_dev=BB_STD)
    bb_upper = bb_obj.bollinger_hband()
    bb_lower = bb_obj.bollinger_lband()

    # Mirror main.compute_macd_status: in the trailing 3 bars, 2+ bullish bars
    # is BULLISH, 2+ bearish bars is BEARISH, otherwise NEUTRAL.
    bullish_count = (macd > macd_signal).astype(float).rolling(3, min_periods=3).sum()
    bearish_count = (macd < macd_signal).astype(float).rolling(3, min_periods=3).sum()
    macd_status = np.select(
        [bullish_count >= 2, bearish_count >= 2],
        ["BULLISH", "BEARISH"],
        default="NEUTRAL",
    )

    rsi_score = np.where(
        rsi <= 30,
        1.0,
        np.where(rsi >= 70, -1.0, 1.0 - 2.0 * ((rsi - 30.0) / 40.0)),
    )
    macd_score = np.where(
        macd_status == "BULLISH",
        1.0,
        np.where(macd_status == "BEARISH", -1.0, 0.0),
    )
    close = work["close"]
    bb_score = np.where(
        close <= bb_lower,
        1.0,
        np.where(close >= bb_upper, -1.0, 0.0),
    )

    weighted = (
        rsi_score * RSI_WEIGHT
        + macd_score * MACD_WEIGHT
        + bb_score * BB_WEIGHT
    )
    raw_score = ((weighted / TECH_WEIGHT_TOTAL) + 1.0) / 2.0 * 100.0
    clipped = np.clip(raw_score, 1.0, 95.0)
    scores = pd.Series(np.floor(clipped), index=work.index, dtype=float)

    valid = (
        rsi.notna()
        & macd.notna()
        & macd_signal.notna()
        & bb_upper.notna()
        & bb_lower.notna()
        & close.notna()
    )
    return scores.where(valid)


def _safe_round(value, digits: int = 6):
    if value is None:
        return None
    number = float(value)
    if not np.isfinite(number):
        return None
    return round(number, digits)


def _compute_metrics(
    equity_values: list[float],
    dates: list[pd.Timestamp],
    initial_capital: float,
    trade_returns: list[float],
) -> dict:
    equity = np.asarray(equity_values, dtype=float)
    series = np.concatenate(([initial_capital], equity))
    final_equity = float(series[-1])
    total_return = final_equity / initial_capital - 1.0

    elapsed_days = (dates[-1] - dates[0]).days
    if elapsed_days > 0:
        years = elapsed_days / 365.25
    else:
        years = max(len(equity) / TRADING_DAYS_PER_YEAR, 1.0 / TRADING_DAYS_PER_YEAR)

    if final_equity > 0:
        cagr = (final_equity / initial_capital) ** (1.0 / years) - 1.0
    else:
        cagr = -1.0

    daily_returns = series[1:] / series[:-1] - 1.0
    if len(daily_returns) >= 2:
        std = float(np.std(daily_returns, ddof=1))
        sharpe = (
            float(np.mean(daily_returns) / std * np.sqrt(TRADING_DAYS_PER_YEAR))
            if std > 0
            else 0.0
        )
    else:
        sharpe = 0.0

    running_peak = np.maximum.accumulate(series)
    drawdowns = series / running_peak - 1.0
    max_drawdown = float(np.min(drawdowns))

    number_of_trades = len(trade_returns)
    wins = sum(1 for trade_return in trade_returns if trade_return > 0)
    win_rate = wins / number_of_trades if number_of_trades > 0 else 0.0

    return {
        "total_return": _safe_round(total_return),
        "cagr": _safe_round(cagr),
        "sharpe": _safe_round(sharpe),
        "max_drawdown": _safe_round(max_drawdown),
        "win_rate": _safe_round(win_rate),
        "number_of_trades": int(number_of_trades),
        "final_equity": _safe_round(final_equity),
    }


def run_backtest_on_frame(
    df: pd.DataFrame,
    start=None,
    end=None,
    upper_threshold: float = 60.0,
    cost_bps: float = 10.0,
    initial_capital: float = 1.0,
) -> dict:
    """Run a long/flat backtest over an OHLCV DataFrame.

    Position rule: long when the prior bar's technical score is greater than
    upper_threshold, flat otherwise. The prior bar's signal is executed at the
    current bar's open. cost_bps is charged on each position change (entry/exit).
    """
    if cost_bps < 0:
        raise ValueError("cost_bps must be non-negative.")
    if initial_capital <= 0:
        raise ValueError("initial_capital must be positive.")

    work = _normalize_frame(df)
    scores = compute_technical_scores(work)
    dates = work.index

    start_ts = _parse_date(start)
    end_ts = _parse_date(end)
    if start_ts is not None and end_ts is not None and start_ts >= end_ts:
        raise ValueError("start date must be before end date.")

    window_positions = [
        i
        for i, date in enumerate(dates)
        if (start_ts is None or date >= start_ts) and (end_ts is None or date <= end_ts)
    ]
    if not window_positions:
        raise ValueError("No price bars in the requested date range.")

    # Drop leading bars whose indicators are not yet available.
    first_valid = 0
    while first_valid < len(window_positions) and pd.isna(scores.iloc[window_positions[first_valid]]):
        first_valid += 1
    eval_positions = window_positions[first_valid:]
    if len(eval_positions) < 2:
        raise ValueError("Not enough history in the date range to run a backtest.")

    cost_rate = float(cost_bps) / 10000.0
    strategy_equity = float(initial_capital)
    buy_hold_equity = float(initial_capital)
    position = 0
    prev_close = None
    last_close = None
    last_date = None
    open_trade = None
    trades = []
    equity_curve = []
    equity_values = []
    curve_dates = []

    for step, idx in enumerate(eval_positions):
        open_price = float(work["open"].iloc[idx])
        close_price = float(work["close"].iloc[idx])
        if open_price <= 0 or close_price <= 0:
            continue

        date_label = dates[idx].strftime("%Y-%m-%d")
        prev_score = scores.iloc[idx - 1] if idx > 0 else np.nan
        desired = 1 if (not pd.isna(prev_score) and prev_score > upper_threshold) else 0

        if step == 0:
            if desired != position:
                strategy_equity *= 1.0 - cost_rate * abs(desired - position)
                if desired == 1:
                    open_trade = {"entry_date": date_label, "entry_price": open_price}
                position = desired
            strategy_equity *= 1.0 + position * (close_price / open_price - 1.0)
            buy_hold_equity = initial_capital * (1.0 - cost_rate) * (close_price / open_price)
        else:
            strategy_equity *= 1.0 + position * (open_price / prev_close - 1.0)
            if desired != position:
                strategy_equity *= 1.0 - cost_rate * abs(desired - position)
                if desired == 1:
                    open_trade = {"entry_date": date_label, "entry_price": open_price}
                elif position == 1 and open_trade is not None:
                    entry_price = open_trade["entry_price"]
                    net_return = (1.0 - cost_rate) ** 2 * (open_price / entry_price) - 1.0
                    trades.append(
                        {
                            "entry_date": open_trade["entry_date"],
                            "exit_date": date_label,
                            "entry_price": _safe_round(entry_price, 4),
                            "exit_price": _safe_round(open_price, 4),
                            "return": _safe_round(net_return),
                            "open_at_end": False,
                        }
                    )
                    open_trade = None
                position = desired
            strategy_equity *= 1.0 + position * (close_price / open_price - 1.0)
            buy_hold_equity *= close_price / prev_close

        prev_close = close_price
        last_close = close_price
        last_date = date_label
        equity_values.append(strategy_equity)
        curve_dates.append(dates[idx])
        equity_curve.append(
            {
                "date": date_label,
                "strategy": _safe_round(strategy_equity),
                "buy_and_hold": _safe_round(buy_hold_equity),
            }
        )


    if len(equity_values) < 2:
        raise ValueError("Not enough valid bars to compute backtest metrics.")

    if position == 1 and open_trade is not None:
        entry_price = open_trade["entry_price"]
        # Mark-to-market at the final close; only the entry cost was actually paid.
        net_return = (1.0 - cost_rate) * (last_close / entry_price) - 1.0
        trades.append(
            {
                "entry_date": open_trade["entry_date"],
                "exit_date": last_date,
                "entry_price": _safe_round(entry_price, 4),
                "exit_price": _safe_round(last_close, 4),
                "return": _safe_round(net_return),
                "open_at_end": True,
            }
        )

    strategy_trade_returns = [trade["return"] for trade in trades if trade["return"] is not None]
    strategy_metrics = _compute_metrics(
        equity_values, curve_dates, initial_capital, strategy_trade_returns
    )

    buy_hold_values = [point["buy_and_hold"] for point in equity_curve]
    buy_hold_total = buy_hold_values[-1] / initial_capital - 1.0
    buy_hold_metrics = _compute_metrics(
        buy_hold_values, curve_dates, initial_capital, [buy_hold_total]
    )

    return {
        "strategy": {
            "name": "technical_score_long_flat",
            "upper_threshold": float(upper_threshold),
            "cost_bps": float(cost_bps),
            "cost_model": "cost_bps charged on each position change (entry and exit)",
            "signal_execution": "signal at bar t close executed at bar t+1 open",
            "score_method": (
                "Technical-only score from RSI, MACD (3-bar confirmation), and "
                "Bollinger bands. News sentiment, macro telemetry, and options "
                "flow are excluded because historical values are unavailable."
            ),
        },
        "disclaimer": DISCLAIMER,
        "evaluation_start": equity_curve[0]["date"],
        "evaluation_end": equity_curve[-1]["date"],
        "bars": len(equity_curve),
        "metrics": {
            "strategy": strategy_metrics,
            "buy_and_hold": buy_hold_metrics,
        },
        "equity_curve": equity_curve,
        "trades": trades,
    }


def run_backtest(
    ticker: str,
    start_date="2018-01-01",
    end_date=None,
    upper_threshold: float = 60.0,
    cost_bps: float = 10.0,
) -> dict:
    """Fetch daily OHLCV history and run the technical-only backtest."""
    symbol = (ticker or "").upper().strip()
    if not symbol:
        raise ValueError("ticker is required.")

    start_ts = _parse_date(start_date)
    end_ts = _parse_date(end_date) if end_date else _parse_date(datetime.now(timezone.utc).date())
    if start_ts is None or end_ts is None:
        raise ValueError("start_date and end_date are required.")
    if start_ts >= end_ts:
        raise ValueError("start_date must be before end_date.")

    # Fetch extra history before start_date so indicators are warmed up without
    # using any data after the evaluation date.
    warmup_start = start_ts - pd.Timedelta(days=120)
    fetch_end = end_ts + pd.Timedelta(days=1)
    history = yf.Ticker(symbol).history(
        start=warmup_start.strftime("%Y-%m-%d"),
        end=fetch_end.strftime("%Y-%m-%d"),
        auto_adjust=True,
    )
    if history.empty:
        raise ValueError(f"No market data returned for '{symbol}'.")

    result = run_backtest_on_frame(
        history,
        start=start_ts,
        end=end_ts,
        upper_threshold=upper_threshold,
        cost_bps=cost_bps,
    )
    result["ticker"] = symbol
    result["start_date"] = start_ts.strftime("%Y-%m-%d")
    result["end_date"] = end_ts.strftime("%Y-%m-%d")
    return result
