# AlphaQuant ML Model Card

## Data

- Source: Yahoo Finance daily OHLCV via `yfinance`, 5-year lookback per ticker.
- Universe (30 liquid tickers): `SPY, QQQ, IWM, DIA, AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA, AVGO, AMD, INTC, TSM, QCOM, MU, JPM, BAC, GS, V, JNJ, LLY, UNH, PFE, XOM, CVX, WMT, COST, HD`.
- Snapshot used for the committed metrics (2026-12-16): 36,600 labeled rows across 1,220 unique trading dates for LightGBM; 37,020 rows for Isolation Forest.

## Target

- LightGBM predicts whether `close[t+3] > close[t]` (3-trading-day direction, binary 1=up / 0=down).
- Features: `rsi`, `macd_diff`, `bb_position`, `bb_width`, `atr_pct`, `vol_10d`, `volume_ratio`.

## Validation Method

- Walk-forward time-series validation using `sklearn.model_selection.TimeSeriesSplit` on unique trading dates.
- 5 folds with a gap of 3 unique dates between train and test, matching the 3-day prediction horizon to avoid label leakage.
- Probabilities are calibrated with `CalibratedClassifierCV` (sigmoid/Platt scaling, 3 folds) fitted only inside each training fold.
- Reported per fold and mean: accuracy, ROC-AUC, log-loss, and a majority-class baseline trained from the fold's training base rate.

## Metrics

Committed snapshot (see `models/lightgbm_metrics.json` for per-fold values):

| Metric | Model | Majority baseline |
| --- | ---: | ---: |
| Mean accuracy | 0.5291 | 0.5319 |
| Mean ROC-AUC | 0.5039 | n/a |
| Mean log-loss | 0.6917 | 0.6914 |

- Isolation Forest: `StandardScaler` + `IsolationForest(contamination=0.05, n_estimators=100)`, training flag rate 5.00% (1,851 / 37,020 rows). Contamination is an explicit assumption because no anomaly labels exist.

## Limitations

- The current feature set shows essentially no held-out directional edge: mean ROC-AUC is near 0.50 and accuracy/log-loss do not beat the majority-class baseline. Do not present `prob_up` as a reliable forecast.
- Daily OHLCV technical indicators only; no fundamentals, news, macro data, order flow, or transaction costs/slippage.
- Walk-forward validation reduces leakage but does not eliminate regime shift, survivorship bias, or Yahoo Finance data-quality issues.
- Calibration is historical and can drift; probabilities are estimates, not guarantees.
- The Isolation Forest contamination rate is a modeling assumption, not a validated anomaly prevalence.
