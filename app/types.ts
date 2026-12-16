export interface AnalysisResult {
  ticker: string;
  live_price: number;
  sentiment_score: number;
  key_findings: string[];
  unbiased_check: string;
  macro_context: string;
  agent_logs: {
    sentiment: string;
    auditor: string;
    risk: string;
  };
  resolved_ticker: string;
  received_query: string;
  macro_telemetry: {
    us_10y_yield: number;
    vix_close: number;
    dxy: number;
    dxy_regime: string;
    put_call_ratio: number;
    options_regime: string;
    liquidity_regime: string;
    volatility_regime: string;
  };
  indicators: {
    rsi: number;
    macd_status: string;
    bollinger_zone: string;
    average_true_range: number;
    volatility_profile: string;
    volume_conviction: string;
  };
  ml_telemetry: {
    feature_importance_ranking: string[];
    lexicon_sentiment_score: number;
    prob_up: number | null;
    anomaly_flag: boolean;
  };
}

export interface BacktestMetrics {
  total_return: number | null;
  cagr: number | null;
  sharpe: number | null;
  max_drawdown: number | null;
  win_rate: number | null;
  number_of_trades: number;
  final_equity: number | null;
}

export interface BacktestEquityPoint {
  date: string;
  strategy: number;
  buy_and_hold: number;
}

export interface BacktestTrade {
  entry_date: string;
  exit_date: string;
  entry_price: number | null;
  exit_price: number | null;
  return: number | null;
  open_at_end: boolean;
}

export interface BacktestResult {
  ticker: string;
  start_date: string;
  end_date: string;
  evaluation_start: string;
  evaluation_end: string;
  bars: number;
  strategy: {
    name: string;
    upper_threshold: number;
    cost_bps: number;
    cost_model: string;
    signal_execution: string;
    score_method: string;
  };
  disclaimer: string;
  metrics: {
    strategy: BacktestMetrics;
    buy_and_hold: BacktestMetrics;
  };
  equity_curve: BacktestEquityPoint[];
  trades: BacktestTrade[];
}
